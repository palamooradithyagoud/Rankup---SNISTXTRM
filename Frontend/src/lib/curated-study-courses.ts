import type { StudyVideoItem } from "@/types/videos";

export type StudySubjectId = "physics" | "chemistry" | "maths";

export interface CuratedStudyGroup {
  id: StudySubjectId;
  label: string;
  items: StudyVideoItem[];
}

export const CURATED_PW_STUDY_GROUPS: CuratedStudyGroup[] = [
  {
    id: "physics",
    label: "Physics",
    items: [
      {
        item_id: "PLxyGaR3hEy3gYPGsrnKx-XAi3yV6rocEx",
        item_type: "playlist",
        title: "Complete PHYSICS in One Shot for JEE Main + Advanced",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/wE0xrUuJLnk/hqdefault.jpg",
        duration_label: "26 videos",
        video_count: 26,
      },
      {
        item_id: "PLF_7kfnwLFCEbuqbwU9hyghx5vHpaBPRo",
        item_type: "playlist",
        title: "Class 11 PHYSICS : IIT JEE MAINS + NEET",
        channel_title: "Physics Wallah - Alakh Pandey",
        thumbnail_url: "https://i.ytimg.com/vi/e3yRZaynPE0/hqdefault.jpg",
        duration_label: "50+ videos",
        video_count: 50,
      },
      {
        item_id: "GLEZZdGwuXU",
        item_type: "video",
        title: "ELECTRIC CHARGES AND FIELDS in One Shot: All Concepts & PYQs Covered",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/GLEZZdGwuXU/hqdefault.jpg",
        duration_label: "11h 27m",
        video_count: 1,
      },
      {
        item_id: "StwUNDxdw2c",
        item_type: "video",
        title: "ELECTROSTATICS in 1 Shot - All Concepts Covered | JEE Main & Advanced",
        channel_title: "Lakshya JEE",
        thumbnail_url: "https://i.ytimg.com/vi/StwUNDxdw2c/hqdefault.jpg",
        duration_label: "3h 47m",
        video_count: 1,
      },
    ],
  },
  {
    id: "chemistry",
    label: "Chemistry",
    items: [
      {
        item_id: "PLxyGaR3hEy3joVGFUCCKG5BIKBSBW5ihL",
        item_type: "playlist",
        title: "Manzil 2025: Complete CHEMISTRY in One Shot for JEE Main + Advanced",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/pi0bAxOGHIo/hqdefault.jpg",
        duration_label: "24 videos",
        video_count: 24,
      },
      {
        item_id: "PLF_7kfnwLFCESr13AdOMhsUZ1_ymA0Ly4",
        item_type: "playlist",
        title: "PACE SERIES - Chemistry | Atomic Structure | Class 11 | IIT JEE",
        channel_title: "Physics Wallah - Alakh Pandey",
        thumbnail_url: "https://i.ytimg.com/vi/kCeN5ifF2t8/hqdefault.jpg",
        duration_label: "18 videos",
        video_count: 18,
      },
      {
        item_id: "PLF_7kfnwLFCGzzyaPRyNjSXRRR7W_qmny",
        item_type: "playlist",
        title: "Chemical Bonding | Class 11 IIT JEE & NEET",
        channel_title: "Physics Wallah - Alakh Pandey",
        thumbnail_url: "https://i.ytimg.com/vi/daPAcFFSFdY/hqdefault.jpg",
        duration_label: "16 videos",
        video_count: 16,
      },
      {
        item_id: "kS8s_WX0IlY",
        item_type: "video",
        title: "CHEMICAL BONDING in One Shot: All Concepts & PYQs Covered",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/kS8s_WX0IlY/hqdefault.jpg",
        duration_label: "9h 29m",
        video_count: 1,
      },
    ],
  },
  {
    id: "maths",
    label: "Maths",
    items: [
      {
        item_id: "PLxyGaR3hEy3hJnlzYRfM6-sFuIEj0WRoC",
        item_type: "playlist",
        title: "Complete MATHS in One Shot for JEE Main + Advanced",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/Z5uGIO_11vM/hqdefault.jpg",
        duration_label: "29 videos",
        video_count: 29,
      },
      {
        item_id: "PLxyGaR3hEy3gKzL4VAdnCwo7KaAh7OT8h",
        item_type: "playlist",
        title: "Complete Class 11 + JEE MATHEMATICS - JEE Mind Map",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/plJ3cGY3qs8/hqdefault.jpg",
        duration_label: "14 videos",
        video_count: 14,
      },
      {
        item_id: "925SY-xvuj8",
        item_type: "video",
        title: "INDEFINITE INTEGRATION in One Shot: All Concepts & PYQs Covered",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/925SY-xvuj8/hqdefault.jpg",
        duration_label: "5h 19m",
        video_count: 1,
      },
      {
        item_id: "9-CKzlnJaR8",
        item_type: "video",
        title: "Manzil 2027: MATRICES in One Shot: Complete Concepts & PYQs",
        channel_title: "JEE Wallah",
        thumbnail_url: "https://i.ytimg.com/vi/9-CKzlnJaR8/hqdefault.jpg",
        duration_label: "5h 59m",
        video_count: 1,
      },
    ],
  },
];
