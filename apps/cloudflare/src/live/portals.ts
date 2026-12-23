export interface ExamPortal {
  readonly id: string;
  readonly org: string;
  readonly url: string;
  readonly tier: 1 | 2 | 3;
  readonly sections?: readonly string[];
}

export const ALL_EXAM_PORTALS: readonly ExamPortal[] = [
  {
    "id": "upsc",
    "org": "UPSC",
    "url": "https://www.upsc.gov.in/whats-new",
    "tier": 1,
    "sections": [
      "https://www.upsc.gov.in/results/examination-final-results/",
      "https://www.upsc.gov.in/results/",
      "https://www.upsc.gov.in/"
    ]
  },
  {
    "id": "ssc",
    "org": "SSC",
    "url": "https://ssc.gov.in/home/notice-board",
    "tier": 1,
    "sections": [
      "https://ssc.gov.in/home/result",
      "https://ssc.gov.in/home/answer-key",
      "https://ssc.gov.in/home"
    ]
  },
  {
    "id": "nta",
    "org": "NTA",
    "url": "https://nta.ac.in/NoticeBoardArchive",
    "tier": 1,
    "sections": [
      "https://nta.ac.in/"
    ]
  },
  {
    "id": "rrb",
    "org": "RRB",
    "url": "https://www.rrbcdg.gov.in/",
    "tier": 1,
    "sections": [
      "https://rrb.indianrailways.gov.in/",
      "https://www.rrbpatna.gov.in/",
      "https://www.rrbbnc.gov.in/",
      "https://www.rrbsecunderabad.gov.in/",
      "https://www.rrbkolkata.gov.in/",
      "https://www.rrcb.gov.in/"
    ]
  },
  {
    "id": "ibps",
    "org": "IBPS",
    "url": "https://www.ibps.in/index.php/crp-updates/",
    "tier": 1,
    "sections": [
      "https://www.ibps.in/",
      "https://www.ibps.in/index.php/rural-bank-xv/",
      "https://www.ibps.in/index.php/crp-clerical-cadre-xvi/",
      "https://www.ibps.in/index.php/crp-po-mt-xvi/",
      "https://www.ibps.in/index.php/crp-specialist-officers-xvi/"
    ]
  },
  {
    "id": "nabard",
    "org": "NABARD",
    "url": "https://www.nabard.org/careers-notices1.aspx?cid=693&id=26",
    "tier": 1
  },
  {
    "id": "fci",
    "org": "FCI",
    "url": "https://fci.gov.in/",
    "tier": 1
  },
  {
    "id": "ctet",
    "org": "CTET",
    "url": "https://ctet.nic.in/document-category/public-notices/",
    "tier": 1,
    "sections": [
      "https://ctet.nic.in/"
    ]
  },
  {
    "id": "epfo",
    "org": "EPFO",
    "url": "https://pmvbry.epfindia.gov.in/archive-recruitments/",
    "tier": 2,
    "sections": [
      "https://www.epfindia.gov.in/"
    ]
  },
  {
    "id": "icar",
    "org": "ICAR",
    "url": "https://icar.org.in/",
    "tier": 2
  },
  {
    "id": "asrb",
    "org": "ASRB",
    "url": "https://www.asrb.org.in/",
    "tier": 2,
    "sections": [
      "https://www.asrb.org.in/notice",
      "https://www.asrb.org.in/vacancies"
    ]
  },
  {
    "id": "br_bpsc",
    "org": "BPSC",
    "url": "https://bpsc.bihar.gov.in/",
    "tier": 2,
    "sections": [
      "https://bpsc.bihar.gov.in/hi/advertisement-2/"
    ]
  },
  {
    "id": "cg_psc",
    "org": "CGPSC",
    "url": "https://psc.cg.gov.in/",
    "tier": 2,
    "sections": [
      "https://psc.cg.gov.in/htm/Advertisement.htm",
      "https://psc.cg.gov.in/htm/model_answer.html"
    ]
  },
  {
    "id": "hr_psc",
    "org": "HPSC",
    "url": "https://hpsc.gov.in/",
    "tier": 2,
    "sections": [
      "https://hpsc.gov.in/en-us/Instructions",
      "https://hpsc.gov.in/en-us/Examination/Results"
    ]
  },
  {
    "id": "hr_sssc",
    "org": "HSSC",
    "url": "https://hssc.gov.in/",
    "tier": 2
  },
  {
    "id": "hp_psc",
    "org": "HPPSC",
    "url": "https://hppsc.hp.gov.in/",
    "tier": 3
  },
  {
    "id": "jh_psc",
    "org": "JPSC",
    "url": "https://www.jpsc.gov.in/",
    "tier": 2
  },
  {
    "id": "mp_psc",
    "org": "MPPSC",
    "url": "https://mppsc.mp.gov.in/",
    "tier": 2
  },
  {
    "id": "rj_psc",
    "org": "RPSC",
    "url": "https://rpsc.rajasthan.gov.in/",
    "tier": 2
  },
  {
    "id": "up_psc",
    "org": "UPPSC",
    "url": "https://uppsc.up.nic.in/",
    "tier": 1,
    "sections": [
      "https://uppsc.up.nic.in/OuterPages/NoticeAlert.aspx",
      "https://uppsc.up.nic.in/CandidatePages/Notifications.aspx",
      "https://uppsc.up.nic.in/CandidatePages/Result/Results.aspx"
    ]
  },
  {
    "id": "up_sssc",
    "org": "UPSSSC",
    "url": "https://upsssc.gov.in/Default.aspx",
    "tier": 1,
    "sections": [
      "https://upsssc.gov.in/AllNotifications.aspx",
      "https://upsssc.gov.in/"
    ]
  },
  {
    "id": "up_prpb",
    "org": "UPPRPB",
    "url": "https://uppbpb.gov.in/home/notice",
    "tier": 1,
    "sections": [
      "https://uppbpb.gov.in/"
    ]
  },
  {
    "id": "up_deled",
    "org": "UP D.El.Ed",
    "url": "https://updeled.gov.in/DefaultDELED.aspx",
    "tier": 1,
    "sections": [
      "https://updeled.gov.in/"
    ]
  },
  {
    "id": "up_essc",
    "org": "UPESSC",
    "url": "https://apply.upessc.org/",
    "sections": ["https://apply.upessc.org/admit-card", "https://upessc.up.gov.in/"],
    "tier": 1
  },
  {
    "id": "uk_psc",
    "org": "UKPSC",
    "url": "https://psc.uk.gov.in/",
    "tier": 2
  },
  {
    "id": "dl_dsssb",
    "org": "DSSSB",
    "url": "https://dsssb.delhi.gov.in/notifications",
    "tier": 2,
    "sections": [
      "https://dsssb.delhi.gov.in/results",
      "https://dsssb.delhi.gov.in/doit/dsssb/latest-result",
      "https://dsssb.delhi.gov.in/recruitment",
      "https://dsssb.delhi.gov.in/"
    ]
  },
  {
    "id": "supreme_court_india",
    "org": "Supreme Court of India",
    "url": "https://www.sci.gov.in/recruitments/",
    "tier": 2
  },
  {
    "id": "allahabad_high_court",
    "org": "Allahabad High Court",
    "url": "https://allahabadhighcourt.in/calendar/itemWiseList.jsp?group=7",
    "tier": 2,
    "sections": [
      "https://allahabadhighcourt.in/"
    ]
  },
  {
    "id": "patna_high_court",
    "org": "Patna High Court",
    "url": "https://patnahighcourt.gov.in/notices/recruitments",
    "tier": 2
  },
  {
    "id": "delhi_high_court",
    "org": "Delhi High Court",
    "url": "https://delhihighcourt.nic.in/web/job-openings",
    "tier": 2,
    "sections": [
      "https://delhihighcourt.nic.in/web/recruitment-results-current",
      "https://delhihighcourt.nic.in/web/public-notices"
    ]
  }
] as const;
