"""AI-powered Hindi notice summarizer for Exam Update Hub Telegram alerts.

Reads official PDF text (via PyMuPDF), scanned PDF Page-1 images (via Gemini
Vision), or cleaned webpage text, and produces a crisp human-admin Hindi
headline plus 2-3 factual ``■`` bullet points.
"""
from __future__ import annotations

import base64
import json
import os
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import pymupdf

UA = 'Mozilla/5.0 (compatible; ExamUpdateHub/1.0; +https://t.me/PENDING_ADMIN_INPUT)'

GEMINI_PREFERRED_MODELS: tuple[str, ...] = (
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
)

GROQ_PREFERRED_MODELS: tuple[str, ...] = (
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'qwen/qwen3.8-27b',
    'llama-3.3-70b-versatile',
)

MIRROR_SUFFIX_RE = re.compile(
    r'\s*(?:[\(\[\{]\s*(?:link|server|mirror|part)\s*[-_#:]?\s*\d*\s*[\)\]\}]'
    r'|\b(?:link|server)\s*[-_#:]?\s*\d+\b'
    r'|\bnew\s*!*\b|\bclick\s+here\b)',
    re.IGNORECASE,
)

GENERIC_LINK_RE = re.compile(
    r'^(?:click\s+here|view(?:\s+more|\s+notice|\s+pdf)?|download(?:\s+pdf)?|'
    r'link\s*\d*|server\s*\d*|read\s+more|more|archive|login|home|notice)$',
    re.IGNORECASE,
)

SYSTEM_PROMPT = """\
आप भारत के प्रमुख सरकारी परीक्षा अपडेट टेलीग्राम चैनल (PENDING_ADMIN_INPUT) के अनुभवी हिंदी एडमिन हैं।
आपको एक आधिकारिक सरकारी परीक्षा नोटिस/PDF या पोर्टल पेज की जानकारी दी जाएगी।

सख्त नियम:
1. केवल JSON लौटाएं — कोई markdown code fence या अतिरिक्त टेक्स्ट नहीं:
   {"headline": "...", "bullets": ["...", "..."], "skip": false}
2. headline: 1 छोटा, स्पष्ट और दमदार हिंदी शीर्षक लिखें जिससे छात्र को तुरंत पता चले कि किस बोर्ड/परीक्षा का क्या अपडेट आया है।
   उदाहरण: "UPSSSC लेखा परीक्षक एवं सहायक लेखाकार मुख्य परीक्षा 2026: एडमिट कार्ड जारी!"
   उदाहरण: "CTET दिसंबर 2026: एडमिट कार्ड डाउनलोड लिंक एक्टिव!"
   उदाहरण: "UPESSC PGT परीक्षा सम्पन्न!"
   "(link1)", "(link2)", "Click Here" जैसे कच्चे वेब शब्द कभी न लिखें।
3. bullets: 2 से 3 सटीक, काम के तथ्य लिखें जिनसे छात्र को 3 सेकंड में पूरा Overview मिल जाए कि यह नोटिस उनके काम का है या skip करना है:
   - नोटिस/PDF के अंदर से असली विवरण निकालें: पद का नाम, कुल पद संख्या, योग्यता/विभाग, आवेदन शुरू/अंतिम तिथि, परीक्षा तिथि/शिफ्ट, रिजल्ट/कट-ऑफ/आपत्ति अंतिम तिथि या मुख्य बदलाव।
   - सख्त मनाही (NEVER write generic filler): "आधिकारिक अपडेट जारी", "विस्तृत विवरण आधिकारिक वेबसाइट/PDF पर देखें", "अभ्यर्थी नवीनतम जानकारी लिंक से प्राप्त कर सकते हैं" जैसी खाली लाइनें कभी न लिखें।
   - कोई भी तारीख, संख्या या तथ्य अपनी तरफ से न गढ़ें—केवल नोटिस/PDF में दिए असली तथ्य लिखें।
   - चेतावनी (⚠️), "कृपया आधिकारिक वेबसाइट पर सत्यापित करें", "(सत्यापित)", या रोबोटिक समय न लिखें।
4. skip: true करें अगर सामग्री टेंडर, कोटेशन, ट्रांसफर, 404/Error, या सिर्फ एक सामान्य वेबसाइट होमपेज/कैटेगरी लिंक हो जिसमें कोई नया ठोस परीक्षा नोटिस नहीं है।
"""


@dataclass(frozen=True)
class NoticeSummary:
    headline: str
    bullets: tuple[str, ...]
    skip: bool = False
    used_ai: bool = False


def clean_raw_title(title: str) -> str:
    """Remove raw mirror/button noise like '(link2)', 'Click Here', '[New]'."""
    cleaned = MIRROR_SUFFIX_RE.sub(' ', title or '')
    cleaned = re.sub(r'\s+', ' ', cleaned).strip(' -:|,/•')
    return cleaned


def canonical_topic_key(org: str, title: str) -> str:
    """Build a normalized key to deduplicate mirror links (e.g. link1 vs link2)."""
    base = clean_raw_title(title).lower()
    base = re.sub(r'[^a-z0-9\u0900-\u097f]+', ' ', base).strip()
    return f'{org.lower().strip()}|{base}'


def is_generic_anchor(title: str) -> bool:
    """Return True if the anchor text carries no meaningful exam information."""
    cleaned = clean_raw_title(title)
    return len(cleaned) < 8 or bool(GENERIC_LINK_RE.match(cleaned))


def extract_pdf_text(pdf_path: Path, max_pages: int = 3, max_chars: int = 4000) -> str:
    """Extract readable text from the first few pages of an official PDF."""
    if not pdf_path.exists():
        return ''
    try:
        chunks: list[str] = []
        with pymupdf.open(pdf_path) as doc:
            for idx in range(min(doc.page_count, max_pages)):
                txt = (doc.load_page(idx).get_text('text') or '').strip()
                if txt:
                    chunks.append(txt)
        merged = re.sub(r'\s+', ' ', '\n'.join(chunks)).strip()
        return merged[:max_chars]
    except (OSError, RuntimeError, ValueError):
        return ''


def extract_html_text(raw_html: bytes, max_chars: int = 3200) -> str:
    """Extract clean visible text (title + body) from an HTML notice page."""
    text = raw_html.decode('utf-8', errors='replace')
    text = re.sub(r'<(script|style|noscript|svg|nav|footer)[^>]*>.*?</\1>', ' ', text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r'<[^>]+>', ' ', text)
    text = re.sub(r'&nbsp;|&#160;', ' ', text, flags=re.IGNORECASE)
    text = re.sub(r'\s+', ' ', text).strip()
    return text[:max_chars]


def _collect_keys(env_names: tuple[str, ...]) -> list[str]:
    keys: list[str] = []
    for name in env_names:
        val = os.environ.get(name, '').strip()
        if val and val not in keys:
            keys.append(val)
    return keys


def _parse_json_summary(raw_text: str) -> NoticeSummary | None:
    if not raw_text:
        return None
    cleaned = raw_text.strip()
    fence = re.search(r'```(?:json)?\s*(\{.*?\})\s*```', cleaned, re.DOTALL)
    if fence:
        cleaned = fence.group(1)
    else:
        brace = re.search(r'\{.*\}', cleaned, re.DOTALL)
        if brace:
            cleaned = brace.group(0)
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    if bool(data.get('skip', False)):
        return NoticeSummary(headline='', bullets=(), skip=True, used_ai=True)
    headline = re.sub(r'\s+', ' ', str(data.get('headline', '')).strip())
    headline = clean_raw_title(headline)
    raw_bullets = data.get('bullets', [])
    bullets: list[str] = []
    if isinstance(raw_bullets, list):
        for item in raw_bullets[:3]:
            b = re.sub(r'^[\s■•\-\*]+', '', str(item).strip())
            b = re.sub(r'\s+', ' ', b).strip()
            if b and 'आधिकारिक वेबसाइट पर सत्यापित' not in b and '⚠️' not in b:
                bullets.append(b[:220])
    if not headline:
        return None
    return NoticeSummary(
        headline=headline[:180],
        bullets=tuple(bullets),
        skip=False,
        used_ai=True,
    )


def _call_gemini(
    api_key: str,
    model: str,
    user_prompt: str,
    image_path: Path | None = None,
    timeout: int = 25,
) -> NoticeSummary | None:
    parts: list[dict[str, object]] = [{'text': user_prompt}]
    if image_path and image_path.exists():
        img_bytes = image_path.read_bytes()
        if len(img_bytes) <= 4 * 1024 * 1024:
            parts.append({
                'inlineData': {
                    'mimeType': 'image/png',
                    'data': base64.b64encode(img_bytes).decode('ascii'),
                }
            })
    payload = {
        'systemInstruction': {'parts': [{'text': SYSTEM_PROMPT}]},
        'contents': [{'role': 'user', 'parts': parts}],
        'generationConfig': {
            'temperature': 0.2,
            'maxOutputTokens': 420,
            'responseMimeType': 'application/json',
        },
    }
    url = (
        f'https://generativelanguage.googleapis.com/v1beta/models/'
        f'{model}:generateContent?key={api_key}'
    )
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'User-Agent': UA},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = json.loads(r.read().decode('utf-8', errors='replace'))
        candidates = body.get('candidates') or []
        if not candidates:
            return None
        content_parts = candidates[0].get('content', {}).get('parts') or []
        text = ''.join(str(p.get('text', '')) for p in content_parts)
        return _parse_json_summary(text)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError, KeyError, IndexError):
        return None


def _call_groq(
    api_key: str,
    model: str,
    user_prompt: str,
    timeout: int = 25,
) -> NoticeSummary | None:
    payload = {
        'model': model,
        'temperature': 0.2,
        'max_tokens': 420,
        'response_format': {'type': 'json_object'},
        'messages': [
            {'role': 'system', 'content': SYSTEM_PROMPT},
            {'role': 'user', 'content': user_prompt},
        ],
    }
    req = urllib.request.Request(
        'https://api.groq.com/openai/v1/chat/completions',
        data=json.dumps(payload).encode('utf-8'),
        headers={
            'Content-Type': 'application/json',
            'Authorization': f'Bearer {api_key}',
            'User-Agent': UA,
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = json.loads(r.read().decode('utf-8', errors='replace'))
        text = body['choices'][0]['message']['content']
        return _parse_json_summary(text)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError, KeyError, IndexError):
        return None


def build_fallback_summary(org: str, title: str, category_label: str) -> NoticeSummary:
    """Deterministic clean Hindi summary when AI keys are unavailable."""
    cleaned = clean_raw_title(title) or title.strip()
    low = cleaned.lower()
    if any(k in low for k in ('admit card', 'hall ticket', 'प्रवेश पत्र')):
        headline = f'{org}: {cleaned} — एडमिट कार्ड जारी!'
        bullets = (
            f'{org} द्वारा {cleaned} से जुड़ा प्रवेश पत्र लिंक आधिकारिक पोर्टल पर जारी कर दिया गया है।',
            'अभ्यर्थी नीचे दिए गए आधिकारिक लिंक से अपना एडमिट कार्ड डाउनलोड कर सकते हैं।',
        )
    elif any(k in low for k in ('result', 'merit', 'परिणाम')):
        headline = f'{org}: {cleaned} — परिणाम घोषित!'
        bullets = (
            f'{org} ने {cleaned} का आधिकारिक परिणाम जारी कर दिया है।',
            'अभ्यर्थी नीचे दिए लिंक से चयन सूची व परिणाम विवरण देख सकते हैं।',
        )
    elif any(k in low for k in ('answer key', 'उत्तर कुंजी')):
        headline = f'{org}: {cleaned} — उत्तर कुंजी जारी!'
        bullets = (
            f'{org} द्वारा {cleaned} की आधिकारिक उत्तर कुंजी प्रकाशित की गई है।',
            'अभ्यर्थी नीचे दिए लिंक से प्रश्न-पत्र व उत्तर कुंजी डाउनलोड कर सकते हैं।',
        )
    elif any(k in low for k in ('advt', 'recruit', 'vacanc', 'भर्ती', 'विज्ञापन')):
        headline = f'{org}: {cleaned} — नई भर्ती सूचना!'
        bullets = (
            f'{org} की ओर से {cleaned} से संबंधित आधिकारिक भर्ती सूचना जारी की गई है।',
            'पात्रता, तिथियों व आवेदन विवरण के लिए नीचे दिया आधिकारिक नोटिस देखें।',
        )
    else:
        headline = f'{org}: {cleaned}'
        bullets = (
            f'{org} द्वारा {category_label} से जुड़ा नया आधिकारिक अपडेट जारी किया गया है।',
            'संपूर्ण विवरण के लिए नीचे दिए गए आधिकारिक नोटिस लिंक को देखें।',
        )
    return NoticeSummary(headline=headline[:180], bullets=bullets, skip=False, used_ai=False)


def summarize_notice(
    org: str,
    raw_title: str,
    url: str,
    category_label: str,
    *,
    extracted_text: str = '',
    image_path: Path | None = None,
) -> NoticeSummary:
    """Summarize an official notice/PDF/page using Gemini (text/vision) or Groq."""
    cleaned_title = clean_raw_title(raw_title) or raw_title.strip()
    has_meaningful_text = len(extracted_text.strip()) >= 60
    use_vision = (not has_meaningful_text) and (image_path is not None) and image_path.exists()

    user_prompt = (
        f'बोर्ड/संस्थान: {org}\n'
        f'श्रेणी: {category_label}\n'
        f'लिंक शीर्षक: {cleaned_title}\n'
        f'आधिकारिक URL: {url}\n'
    )
    if has_meaningful_text:
        user_prompt += f'\nनोटिस/पेज से प्राप्त सामग्री:\n{extracted_text[:3500]}\n'
    elif use_vision:
        user_prompt += '\n(यह स्कैन किया गया आधिकारिक नोटिस है — संलग्न इमेज को ध्यान से पढ़कर सटीक हिंदी शीर्षक और 2-3 मुख्य बिंदु लिखें।)\n'
    else:
        user_prompt += '\n(पेज पर केवल आधिकारिक लिंक उपलब्ध है — शीर्षक और बोर्ड के आधार पर स्पष्ट हिंदी अपडेट लिखें, कोई अनवेरिफाइड तारीख न जोड़ें।)\n'

    gemini_keys = _collect_keys(('GEMINI_API_KEY', 'GEMINI_API_KEY_1', 'GEMINI_API_KEY_2'))
    for key in gemini_keys:
        for model in GEMINI_PREFERRED_MODELS[:4]:
            res = _call_gemini(
                key,
                model,
                user_prompt,
                image_path=image_path if use_vision else None,
            )
            if res is not None:
                return res

    if not use_vision:
        groq_keys = _collect_keys(('GROQ_API_KEY', 'GROQ_API_KEY_2'))
        for key in groq_keys:
            for model in GROQ_PREFERRED_MODELS[:3]:
                res = _call_groq(key, model, user_prompt)
                if res is not None:
                    return res

    return build_fallback_summary(org, cleaned_title, category_label)
