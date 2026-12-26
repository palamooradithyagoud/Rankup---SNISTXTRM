export type StudyVideoType = "video" | "playlist";

export interface StudyVideoItem {
  item_id: string;
  item_type: StudyVideoType;
  title: string;
  channel_title: string;
  thumbnail_url: string;
  duration_label: string;
  video_count: number;
}

export interface StudyPlaylistLesson {
  video_id: string;
  title: string;
  thumbnail_url: string;
  duration_label: string;
  position: number;
}

export interface StudyPlaylistDetails {
  playlist_id: string;
  title: string;
  channel_title: string;
  thumbnail_url: string;
  video_count: number;
  lessons: StudyPlaylistLesson[];
}

export interface SavedStudyVideoRecord {
  item_id: string;
  item_type: StudyVideoType;
  title: string;
  channel_title: string;
  thumbnail_url: string;
  duration_label: string;
  video_count: number;
  completed_video_ids: string[];
  last_video_id: string | null;
  last_video_title: string | null;
  watched_seconds: number;
  progress_percent: number;
  is_saved: boolean;
  updated_at: string;
}
