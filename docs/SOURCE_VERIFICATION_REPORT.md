# Source Verification Report — Phase 2B Controlled Read-Only Audit

**Audit Timestamp:** `2026-12-02T04:58Z` – `2026-12-02T05:02Z`

**Method:** Controlled read-only HTTP GET checks (`curl.exe -L --max-time 20`, no CAPTCHA/WAF bypassing, no form submissions, no crawling beyond 1-level internal verification of discovered links).

## Central Government & National Recruitment

| ID | Official URL Checked | HTTP | Render Mode | Verified Section URLs | Unverified / Pending & Reason |
|---|---|---|---|---|---|
| `ssc` | `https://ssc.gov.in/` | 200 | `js_spa` | Homepage (`Home \| Staff Selection Commission \| GoI`) | All 10 sections `UNKNOWN` (initial HTML has 0 server-rendered `<a>` links; requires bounded browser/API audit) |
| `upsc` | `https://www.upsc.gov.in/` | 200 | `dynamic_server` | `https://www.upsc.gov.in/active-examinations/`, `https://www.upsc.gov.in/advertisements/`, `https://www.upsc.gov.in/examination-calendar/`, `https://www.upsc.gov.in/recruitment-tests/answer-keys/`, `https://www.upsc.gov.in/recruitment-tests/results/`, `https://www.upsc.gov.in/status-of-recruitment-cases-advertisement-wise/corrigendum/` | `admit_card` `UNKNOWN` (`/admit-cards/` returned `Page Not Found \| UPSC`); `exam_city`, `merit_list`, `document_verification` `UNKNOWN` |
| `rrb` | `https://indianrailways.gov.in/` | 200 | `dynamic_server` | `https://rrb.indianrailways.gov.in/`, `https://indianrailways.gov.in/whatsnew/whatsnewviewmore` | Regional zone RRB domains and exam-stage sections `UNKNOWN` |
| `ibps` | `https://www.ibps.in/` | 200 | `dynamic_server` | `https://www.ibps.in/index.php/recruitment/`, `https://www.ibps.in/index.php/crp-updates` | Exam-stage sections `UNKNOWN` (earlier TLS failure recovered on follow-up check) |
| `sbi_careers` | `https://sbi.bank.in/web/careers` | 200 | `js_spa` | Redirected from `https://sbi.co.in/web/careers` | All sections `UNKNOWN` (0 static anchor links in initial HTML) |
| `nabard` | `https://www.nabard.org/` | 200 | `dynamic_server` | `https://www.nabard.org/Hindi/circulars.aspx?cid=504&id=24` | Homepage redirected to `/Hindi/Default.aspx`; recruitment/careers English path `UNKNOWN` |
| `fci` | `https://fci.gov.in/` | 200 | `dynamic_server` | `https://fci.gov.in/whatsnewdetails` | Recruitment & exam-stage sections `UNKNOWN` |
| `icar` | `https://icar.org.in/` | 200 | `dynamic_server` | `https://icar.org.in/en/vacancies`, `https://icar.org.in/en/latest-update` | Exam-stage sections `UNKNOWN` |
| `asrb` | `https://asrb.gov.in/` | 200 | `dynamic_server` | `https://asrb.gov.in/vacancy`, `https://asrb.gov.in/arsexamination`, `https://asrb.gov.in/result` | `asrb.org.in` timed out; active `asrb.gov.in` portal verified via ICAR link; `cbexams.com` sub-portals `UNKNOWN` |
| `iari` | `https://iari.res.in/en/index.php` | 200 | `dynamic_server` | `https://iari.res.in/bms/latest-news/index.php?category=Notice`, `https://iari.res.in/en/news.php`, `https://iari.res.in/bms/announcements/view-results.php` | Admit card / calendar / key sections `UNKNOWN` |
| `nta` | `https://nta.ac.in/` | 200 | `dynamic_server` | `https://nta.ac.in/`, `https://nta.ac.in/Download/Notice/ExamcalendarRevised.pdf`, `https://nta.ac.in/Download/Notice/NTA_Corrigendum_Duplicate_Scorecard.pdf` | Exam-specific sub-portals (`exams.nta.nic.in/*`) `UNKNOWN` |
| `epfo` | `https://www.epfo.gov.in:443/` | 200 | `dynamic_server` | `https://www.epfo.gov.in/recruitments/`, `https://www.epfo.gov.in:443/circulars/` | Exam-stage sections `UNKNOWN` |
| `esic` | `https://esic.gov.in/` | 200 | `dynamic_server` | `https://esic.gov.in/recruitments`, `https://esic.gov.in/circulars` | Exam-stage sections `UNKNOWN` |
| `india_post` | `https://www.indiapost.gov.in/` | 200 | `dynamic_server` | `https://www.indiapost.gov.in/vacancies`, `https://www.indiapost.gov.in/documents/ordersandnotices` | GDS portal and exam-stage sections `UNKNOWN` |
| `employment_news` | `https://employmentnews.gov.in/` | 0 | `unknown` | None | `PENDING_ACCESS`: Connection timed out after 20007ms |

## Uttar Pradesh

| ID | Official URL Checked | HTTP | Render Mode | Verified Section URLs | Unverified / Pending & Reason |
|---|---|---|---|---|---|
| `uppsc` | `https://uppsc.up.nic.in/` | 200 | `dynamic_server` | `https://uppsc.up.nic.in/CandidatePages/Notifications.aspx`, `https://uppsc.up.nic.in/FooterPages/Latest-News`, `https://uppsc.up.nic.in/CandidatePages/Advertismentwise_DownloadDocument.aspx?inptprmtr=ac`, `https://uppsc.up.nic.in/PublicPages/Examinations_Details.aspx?ID=EC` | `exam_city`, `answer_key`, `result`, `merit_list`, `document_verification`, `corrigendum` `UNKNOWN` (homepage mixes Angular bindings with `Open_PDF_DB.aspx`) |
| `upsssc` | `https://upsssc.gov.in/` | 200 | `dynamic_server` | `https://upsssc.gov.in/News.aspx?id=9`, `https://upsssc.gov.in/News.aspx?id=1`, `https://upsssc.gov.in/Online_App/AdmitCard.aspx?ID=MAIN`, `https://upsssc.gov.in/upssscadvdistinti/AdmitCard_wc.aspx?ID=MAIN&L=ac`, `https://upsssc.gov.in/GroupNews.aspx?id=6`, `https://upsssc.gov.in/Online_App/Syllabus_PostWise.aspx?ID=902`, `https://upsssc.gov.in/ResultsDire.aspx`, `https://upsssc.gov.in/Online_App/Download_InterviewLetter_Exam.aspx?ID=DV` | `AllNotifications.aspx` redirected to `Default.aspx`; `merit_list` & `corrigendum` `UNKNOWN` |
| `upprpb` | `https://uppbpb.gov.in/` | 200 | `dynamic_server` | `https://uppbpb.gov.in/Home/DirectRecruitment`, `https://uppbpb.gov.in/Home/Notice`, `https://uppbpb.gov.in/Home/SpecialDates`, `https://uppbpb.gov.in/Home/Result` | `admit_card`, `exam_city`, `answer_key`, `merit_list`, `document_verification`, `corrigendum` `UNKNOWN` |
| `up_police` | `https://uppolice.gov.in/` | 200 | `dynamic_server` | `https://uppolice.gov.in/frmPressRelease.aspx?dgphq&cd=NAA0ADkANQA%3D` | Recruitment sections reside on UPPRPB (`uppbpb.gov.in`) |

## Bihar

| ID | Official URL Checked | HTTP | Render Mode | Verified Section URLs | Unverified / Pending & Reason |
|---|---|---|---|---|---|
| `bpsc` | `https://bpsc.bihar.gov.in/` | 200 | `dynamic_server` | `https://bpsc.bihar.gov.in/advertisement/`, `https://bpsc.bihar.gov.in/`, `https://bpsc.bihar.gov.in/exam-calendar/` | `admit_card`, `exam_city`, `answer_key`, `result`, `merit_list`, `document_verification`, `corrigendum` `UNKNOWN` (notices also appear directly on homepage PDF feed) |
| `bpssc` | `https://bpssc.bihar.gov.in/` | 200 | `static_html` | `https://bpssc.bihar.gov.in/Notices.htm` | External `apply-bpssc.com` portal unverified; remaining sections `UNKNOWN` |
| `csbc` | `https://csbc.bihar.gov.in/` | 200 | `static_html` | `https://csbc.bihar.gov.in/Notices.htm` | External `apply-csbc.com` portal unverified; remaining sections `UNKNOWN` |
| `bssc` | `https://bssc.bihar.gov.in/` | 200 | `static_html` | `https://bssc.bihar.gov.in/NoticeBoard.htm` | Remaining sections `UNKNOWN` (788 links on `NoticeBoard.htm` consolidate ads/results/notices) |
| `btsc` | `https://btsc.bihar.gov.in/` | 200 | `dynamic_server` | `https://btsc.bihar.gov.in/recruitment`, `https://btsc.bihar.gov.in/important-notices`, `https://btsc.bihar.gov.in/admit-card`, `https://btsc.bihar.gov.in/result` | `exam_city`, `exam_calendar`, `answer_key`, `merit_list`, `document_verification`, `corrigendum` `UNKNOWN` |

## Other States (14 Future-Ready Entries)

`mppsc`, `rpsc`, `ukpsc`, `hpsc`, `jpsc`, `cgpsc`, `opsc`, `gpsc`, `mpsc`, `wbpsc`, `tnpsc`, `kerala_psc`, `appsc`, `tspsc` remain `UNVERIFIED` in [`config/source_intelligence/other_states.yaml`](../config/source_intelligence/other_states.yaml) with no fabricated URLs.
