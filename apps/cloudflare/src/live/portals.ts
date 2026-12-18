export interface ExamPortal {
  readonly id: string;
  readonly org: string;
  readonly url: string;
  readonly tier: 1 | 2 | 3;
}

export const ALL_EXAM_PORTALS: readonly ExamPortal[] = [
  {
    "id": "upsc",
    "org": "UPSC",
    "url": "https://www.upsc.gov.in/whats-new",
    "tier": 1
  },
  {
    "id": "ssc",
    "org": "SSC",
    "url": "https://ssc.gov.in/home/notice-board",
    "tier": 1
  },
  {
    "id": "nta",
    "org": "NTA",
    "url": "https://nta.ac.in/NoticeBoardArchive",
    "tier": 1
  },
  {
    "id": "rrb",
    "org": "RRB",
    "url": "https://www.rrbcdg.gov.in/",
    "tier": 1
  },
  {
    "id": "ibps",
    "org": "IBPS",
    "url": "https://www.ibps.in/",
    "tier": 1
  },
  {
    "id": "sbi",
    "org": "SBI",
    "url": "https://sbi.co.in/web/careers/current-openings",
    "tier": 1
  },
  {
    "id": "rbi",
    "org": "RBI",
    "url": "https://opportunities.rbi.org.in/Scripts/Vacancies.aspx",
    "tier": 1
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
    "url": "https://ctet.nic.in/",
    "tier": 1
  },
  {
    "id": "epfo",
    "org": "EPFO",
    "url": "https://www.epfindia.gov.in/site_en/Recruitments.php",
    "tier": 2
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
    "tier": 2
  },
  {
    "id": "india_post",
    "org": "India Post",
    "url": "https://www.indiapost.gov.in/",
    "tier": 2
  },
  {
    "id": "br_bpsc",
    "org": "BPSC",
    "url": "https://www.bpsc.bih.nic.in/",
    "tier": 2
  },
  {
    "id": "cg_psc",
    "org": "CGPSC",
    "url": "https://psc.cg.gov.in/",
    "tier": 2
  },
  {
    "id": "hr_psc",
    "org": "HPSC",
    "url": "https://hpsc.gov.in/",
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
    "tier": 1
  },
  {
    "id": "up_sssc",
    "org": "UPSSSC",
    "url": "https://upsssc.gov.in/AllNotifications.aspx",
    "tier": 1
  },
  {
    "id": "up_prpb",
    "org": "UPPRPB",
    "url": "https://uppbpb.gov.in/Home/Notice",
    "tier": 1
  },
  {
    "id": "up_deled",
    "org": "UP_DELED",
    "url": "https://updeled.gov.in/",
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
    "url": "https://dsssb.delhi.gov.in/recruitment",
    "tier": 2
  },
  {
    "id": "supreme_court_india",
    "org": "Supreme Court of India",
    "url": "https://www.sci.gov.in/daily-order-rop/",
    "tier": 2
  },
  {
    "id": "ecourts_high_courts",
    "org": "ECOURTS_HIGH_COURTS",
    "url": "https://services.ecourts.gov.in/ecourtindia_v6/?p=high_court/index",
    "tier": 3
  },
  {
    "id": "allahabad_high_court",
    "org": "and Lucknow Bench",
    "url": "https://allahabadhighcourt.in/",
    "tier": 2
  },
  {
    "id": "patna_high_court",
    "org": "PATNA_HIGH_COURT",
    "url": "https://patnahighcourt.gov.in/esewa",
    "tier": 2
  },
  {
    "id": "delhi_high_court",
    "org": "High Court of Delhi",
    "url": "https://delhihighcourt.nic.in/web/",
    "tier": 2
  },
  {
    "id": "central_administrative_tribunal",
    "org": "CAT",
    "url": "https://cis.cgat.gov.in/catlive/introduction.php",
    "tier": 2
  }
] as const;
