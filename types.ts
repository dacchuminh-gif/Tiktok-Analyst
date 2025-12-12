
export interface TikTokVideo {
  id: string;
  title: string;
  author: string;
  thumbnail: string;
  duration?: string;
  downloadUrl: string;
  musicUrl?: string; // URL for the audio track
  coverUrl: string;
  playCount?: number; // Estimated or actual views if available
  diggCount?: number; // Likes
  commentCount?: number;
  shareCount?: number;
  isCommerce?: boolean; // True if video has shopping cart/anchors
}

export interface ScriptItem {
  scene: string; // Số cảnh hoặc Tiêu đề cảnh
  visual: string; // Mô tả hình ảnh
  audio: string; // Lời thoại/Âm thanh
}

export interface ContentAnalysis {
  summary: string;
  niche: string;
  hookScore: number;
  hookAnalysis: string;
  structure: string[];
  fullScript?: string; // Legacy: text version
  scriptTable?: ScriptItem[]; // New: Structured version
  viralScore: number;
  improvementTips: string[];
  style: string;
  voice: string;
  visualHooks: string[];
}

export interface AnalysisHistoryItem {
  id: string;
  video?: TikTokVideo;
  channel?: { username: string; avatar: string }; // Optional context
  analysis: ContentAnalysis | ChannelAnalysis; // Can be video or channel analysis
  type: 'video' | 'channel' | 'batch_summary'; // Added batch_summary for history if needed later
  timestamp: number;
}

export interface WinningContent {
  videoId: string;
  title: string;
  reason: string; // Tại sao nội dung này thắng
  performance: string; // Đánh giá hiệu suất (VD: High Views, High Engagement)
}

export interface ChannelCategory {
  name: string;
  percentage: number; // Ước lượng phần trăm
  description: string;
}

export interface ChannelAnalysis {
  username: string;
  healthScore: number; // Điểm sức khỏe kênh 1-100
  healthAnalysis: string;
  
  // Brand Identity
  channelStyle: string;       // Phong cách kênh
  channelVoice: string;       // Giọng điệu
  channelVisuals: string[];   // Điểm nhìn đặc trưng
  
  // Content Strategy
  contentCategories: ChannelCategory[]; // Phân loại nội dung (VD: Giáo dục, Giải trí, Bán hàng)
  productsServices: string[]; // Các sản phẩm/dịch vụ nhận diện được
  
  contentPillars: string[]; // Các tuyến nội dung chính
  audiencePersona: string; // Chân dung khán giả
  
  // Top Content
  topVideos: TikTokVideo[]; // List Top videos (raw data to display)
  winningFormula: WinningContent[]; // Phân tích tại sao thắng
  
  weaknesses: string[]; // Điểm yếu cần khắc phục
  strategicAdvice: string[]; // Lời khuyên chiến lược
}

// Reuse the structure for Batch Summary as it shares the same strategic output fields
export type BatchSummaryAnalysis = ChannelAnalysis;
