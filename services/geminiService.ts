
import { TikTokVideo, ContentAnalysis, ChannelAnalysis, BatchSummaryAnalysis } from "../types";
import { GoogleGenAI, Type } from "@google/genai";

// --- Gemini API Setup ---
const genAI = new GoogleGenAI({ apiKey: process.env.API_KEY });

// --- Helper: Retry Logic for Gemini API ---
const callGeminiWithRetry = async (fn: () => Promise<any>, retries = 3, baseDelay = 2000): Promise<any> => {
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            return await fn();
        } catch (error: any) {
            // Check for 429 (Resource Exhausted) or 503 (Service Unavailable)
            const isRateLimit = error.status === 429 || error.code === 429 || (error.message && error.message.includes('429'));
            const isServerOverload = error.status === 503 || (error.message && error.message.includes('503'));
            
            if ((isRateLimit || isServerOverload) && attempt < retries) {
                const delay = baseDelay * Math.pow(2, attempt) + (Math.random() * 1000); // Exponential backoff + Jitter
                console.warn(`Gemini API Rate Limit/Overload (Attempt ${attempt + 1}/${retries}). Retrying in ${Math.round(delay)}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } else {
                throw error;
            }
        }
    }
};

// --- Proxy Logic ---
const createProxies = (targetUrl: string) => {
    const encoded = encodeURIComponent(targetUrl);
    const cacheBuster = `&_t=${Date.now()}`;
    
    // Rotating reliable proxies
    return [
        `https://corsproxy.io/?${encoded}`,
        `https://api.allorigins.win/raw?url=${encoded}${cacheBuster}`,
        `https://thingproxy.freeboard.io/fetch/${targetUrl}`,
        `https://api.codetabs.com/v1/proxy?quest=${encoded}`
    ];
};

async function fetchWithProxyFallback(targetUrl: string, signal?: AbortSignal, isJson: boolean = true): Promise<any> {
  const MOBILE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
  const proxyList = createProxies(targetUrl);

  for (const proxyUrl of proxyList) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    
    try {
      let fetchOptions: RequestInit = { 
        headers: { 
            'Accept': isJson ? 'application/json' : 'text/html,application/xhtml+xml',
            'User-Agent': MOBILE_UA 
        } 
      };
      
      let timeoutId;
      if (signal) {
        fetchOptions.signal = signal;
      } else {
        const controller = new AbortController();
        timeoutId = setTimeout(() => controller.abort(), 15000); // 15s timeout per proxy
        fetchOptions.signal = controller.signal;
      }

      const response = await fetch(proxyUrl, fetchOptions);
      if (timeoutId) clearTimeout(timeoutId);
      
      if (!response.ok) continue;

      if (isJson) {
          const text = await response.text();
          try {
            const data = JSON.parse(text);
            return data;
          } catch (e) { continue; }
      } else {
          return await response.json(); 
      }
    } catch (error: any) {
      if (error.name === 'AbortError') throw error;
      continue;
    }
  }
  return null;
}

// --- Fetch Binary Media (Video/Audio/Image) ---
async function fetchBinaryWithProxyFallback(targetUrl: string, signal?: AbortSignal): Promise<Blob | null> {
  const encoded = encodeURIComponent(targetUrl);
  // Using reliable binary proxies
  const BINARY_PROXIES = [
      `https://corsproxy.io/?${encoded}`,
      `https://api.codetabs.com/v1/proxy?quest=${encoded}`
  ];

  for (const proxyUrl of BINARY_PROXIES) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 60000); // 60s timeout for video
          const fetchSignal = signal || controller.signal;
          
          const response = await fetch(proxyUrl, { 
              signal: fetchSignal,
              headers: { 'Accept': 'video/mp4, image/jpeg, image/png, */*' } 
          });
          clearTimeout(timeoutId);

          if (!response.ok) continue;
          
          const blob = await response.blob();
          if (blob.size < 100) continue; 
          return blob;
      } catch (e: any) {
          if (e.name === 'AbortError') throw e;
          continue;
      }
  }
  return null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// --- Oembed Fallback (For Shop/Ads Videos) ---
async function fetchOembedData(url: string, signal?: AbortSignal): Promise<TikTokVideo | null> {
    console.log("Attempting Oembed Fallback...");
    // TikTok Oembed Endpoint
    const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`;
    
    // We use proxy because TikTok Oembed has CORS
    const data = await fetchWithProxyFallback(oembedUrl, signal, true);

    if (data && data.title) {
        return {
            id: `oembed_${Date.now()}`,
            title: data.title || "Video TikTok (Shop/Ads)",
            author: data.author_name || data.author_url || "Unknown",
            thumbnail: data.thumbnail_url || "https://cdn-icons-png.flaticon.com/512/3046/3046121.png",
            duration: "Unknown",
            downloadUrl: "", // Empty means no video to play
            coverUrl: data.thumbnail_url,
            playCount: 0,
            diggCount: 0,
            commentCount: 0,
            shareCount: 0,
            isCommerce: false
        };
    }
    return null;
}

// --- Video Fetching Strategy ---
export const analyzeTikTokLink = async (url: string, signal?: AbortSignal): Promise<TikTokVideo | null> => {
  let cleanUrl = url.trim();
  
  // STRATEGY 1: TikWM (Best for Metadata + Video Download)
  try {
      const targetApiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}&hd=1&_rand=${Math.random()}`;
      const data = await fetchWithProxyFallback(targetApiUrl, signal);

      if (data && data.code === 0 && data.data) {
        const d = data.data;
        const anchors = d.anchors || [];
        return {
          id: d.id,
          title: d.title || `TikTok Video ${d.id}`,
          author: d.author ? `@${d.author.nickname}` : "@unknown",
          thumbnail: d.cover,
          duration: d.duration ? String(d.duration) : '0',
          downloadUrl: d.play, 
          musicUrl: d.music,
          coverUrl: d.cover,
          playCount: d.play_count,
          diggCount: d.digg_count,
          commentCount: d.comment_count,
          shareCount: d.share_count,
          isCommerce: anchors.length > 0
        };
      }
  } catch (e) {
      console.warn("TikWM failed, trying fallback...");
  }

  // STRATEGY 2: Oembed Fallback (For Shop/Ads/Restricted Videos)
  // This ensures we ALWAYS get something if the link is valid
  try {
      const fallbackData = await fetchOembedData(cleanUrl, signal);
      if (fallbackData) return fallbackData;
  } catch (e) {
      console.error("Oembed fallback failed", e);
  }

  return null;
};

export const extractUsername = (input: string): string | null => {
  if (input.includes('tiktok.com')) {
      const match = input.match(/@([a-zA-Z0-9_.-]+)/);
      return match ? match[1] : null;
  }
  
  const clean = input.replace('@', '').trim();
  return clean.length > 0 ? clean : null;
};

// --- Channel Fetching ---
export const fetchChannelVideos = async (username: string, signal?: AbortSignal): Promise<{ videos: TikTokVideo[]; userProfile?: any }> => {
  let allVideos: TikTokVideo[] = [];
  let cursor = 0;
  let hasMore = true;
  let attempts = 0;
  const MAX_VIDEOS = 100; 
  const MAX_REQUESTS = 5; 

  let userProfile = undefined;

  while (hasMore && allVideos.length < MAX_VIDEOS && attempts < MAX_REQUESTS) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

    attempts++;
    const targetApiUrl = `https://www.tikwm.com/api/user/posts?unique_id=${encodeURIComponent(username)}&count=33&cursor=${cursor}&hd=1&_rand=${Math.random()}`;
    
    const data = await fetchWithProxyFallback(targetApiUrl, signal);

    if (data && data.code === 0 && data.data) {
      const videoList = data.data.videos || [];
      
      if (videoList.length === 0) {
        hasMore = false;
        break;
      }

      if (!userProfile && videoList.length > 0 && videoList[0].author) {
         userProfile = {
            nickname: videoList[0].author.nickname,
            avatar: videoList[0].author.avatar,
            unique_id: videoList[0].author.unique_id
         };
      }

      const mappedVideos = videoList.map((d: any) => ({
        id: d.video_id || d.id,
        title: d.title || `Video ${d.id}`,
        author: `@${username}`,
        thumbnail: d.cover,
        duration: d.duration ? String(d.duration) : '0',
        downloadUrl: d.play,
        musicUrl: d.music,
        coverUrl: d.cover,
        playCount: d.play_count,
        diggCount: d.digg_count,
        commentCount: d.comment_count,
        shareCount: d.share_count,
        isCommerce: d.anchors && d.anchors.length > 0
      }));

      allVideos = [...allVideos, ...mappedVideos];
      
      if (data.data.cursor && data.data.cursor !== "0" && Number(data.data.cursor) !== cursor) {
         cursor = Number(data.data.cursor);
      } else {
         hasMore = false;
      }
    } else {
       hasMore = false; 
    }
    await new Promise(resolve => setTimeout(resolve, 800));
  }

  return { videos: allVideos, userProfile };
};

// --- Search Videos ---
export const searchTikTokVideos = async (keyword: string, signal?: AbortSignal): Promise<TikTokVideo[]> => {
    let allVideos: TikTokVideo[] = [];
    // Increase count to give the filter more candidates
    const targetApiUrl = `https://www.tikwm.com/api/feed/search?keywords=${encodeURIComponent(keyword)}&count=30&cursor=0&hd=1&_rand=${Math.random()}`;

    try {
        const data = await fetchWithProxyFallback(targetApiUrl, signal);

        if (data && data.code === 0 && data.data && data.data.videos) {
            allVideos = data.data.videos.map((d: any) => ({
                id: d.video_id || d.id,
                title: d.title || `Video ${d.id}`,
                author: d.author ? `@${d.author.unique_id}` : "@unknown",
                thumbnail: d.cover,
                duration: d.duration ? String(d.duration) : '0',
                downloadUrl: d.play,
                musicUrl: d.music,
                coverUrl: d.cover,
                playCount: d.play_count,
                diggCount: d.digg_count,
                commentCount: d.comment_count,
                shareCount: d.share_count,
                isCommerce: d.anchors && d.anchors.length > 0
            }));
        }
    } catch (e) {
        console.error("Search failed", e);
        throw new Error("Không thể tìm kiếm video lúc này. Vui lòng thử lại sau.");
    }

    return allVideos;
};

// --- Keyword Generation from Script (Updated for structured output) ---
export const generateSearchKeywords = async (scriptDescription: string): Promise<{ searchQuery: string, contextSummary: string }> => {
    try {
        const prompt = `
            ROLE: TikTok SEO Specialist & Search Strategist.
            TASK: Analyze the user's script description.
            
            INPUT: "${scriptDescription}"
            
            OUTPUT IN JSON:
            1. "searchQuery": The SINGLE best search query (3-5 words) to find this content on TikTok Vietnam. Prioritize viral keywords (e.g., use "biến hình" instead of "thay quần áo").
            2. "contextSummary": A concise summary of the KEY visual elements, actions, and mood in the script (used for re-ranking later).

            Example:
            Input: "Video funny husband wife fighting over dishes, twist ending"
            Output: {"searchQuery": "hài hước vợ chồng rửa bát", "contextSummary": "couple arguing, doing chores, funny twist, domestic setting"}
        `;

        const response = await callGeminiWithRetry(async () => {
            return await genAI.models.generateContent({
                model: "gemini-2.5-flash",
                contents: prompt,
                config: { responseMimeType: "application/json" }
            });
        });

        if (response.text) {
            return JSON.parse(response.text);
        }
        throw new Error("Empty AI response");
    } catch (error) {
        console.error("Keyword Gen Error", error);
        // Fallback
        return { 
            searchQuery: scriptDescription.split(' ').slice(0, 4).join(' '),
            contextSummary: scriptDescription 
        };
    }
};

// --- Semantic Re-ranking (The Logic Filter) ---
export interface RankedVideo extends TikTokVideo {
    relevanceScore?: number;
    matchReason?: string;
}

export const aiRankVideoRelevance = async (
    userScript: string, 
    videos: TikTokVideo[], 
    signal?: AbortSignal
): Promise<RankedVideo[]> => {
    if (!videos || videos.length === 0) return [];
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

    // 1. Prepare minimal list for AI to save tokens/time
    const candidates = videos.map((v, idx) => ({
        id: v.id,
        index: idx,
        title: v.title, // Title often contains hashtags
        duration: v.duration
    }));

    const prompt = `
        ROLE: Content Curator.
        TASK: Rank TikTok videos based on relevance to a user's Script Requirement.
        
        USER SCRIPT REQUIREMENT: "${userScript}"
        
        CANDIDATE VIDEOS (Title includes hashtags):
        ${JSON.stringify(candidates)}
        
        INSTRUCTIONS:
        1. Analyze each candidate's title/hashtags against the script.
        2. Assign a 'relevanceScore' (0-100). 
           - 90-100: Perfect match (Subject + Mood + Context).
           - 70-89: Good match (Subject matches).
           - 0-50: Irrelevant or just generic keyword match.
        3. Provide a short 'matchReason' (e.g., "Matches topic and humor mood").
        4. Return JSON array: [{ "id": "video_id", "relevanceScore": 95, "matchReason": "..." }, ...]
        5. IMPORTANT: Be strict. If title is vague but hashtags match specific intent, score higher.
    `;

    try {
        const response = await callGeminiWithRetry(async () => {
            return await genAI.models.generateContent({
                model: "gemini-2.5-flash",
                contents: prompt,
                config: { 
                    responseMimeType: "application/json",
                    temperature: 0.1 // Low temp for logical ranking
                }
            });
        });

        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        
        let rankedData: any[] = [];
        if (response.text) {
             rankedData = JSON.parse(response.text);
        }

        // Merge scores back into video objects
        const scoredVideos: RankedVideo[] = videos.map(v => {
            const scoreItem = rankedData.find((r: any) => r.id === v.id);
            return {
                ...v,
                relevanceScore: scoreItem ? scoreItem.relevanceScore : 0,
                matchReason: scoreItem ? scoreItem.matchReason : "Low relevance"
            };
        });

        // Sort descending by score
        return scoredVideos.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));

    } catch (error: any) {
        if (error.name === 'AbortError') throw error;
        console.error("Re-ranking failed", error);
        // Fallback: Return original list unsorted
        return videos.map(v => ({ ...v, relevanceScore: 0, matchReason: "AI ranking unavailable" }));
    }
};


// --- CORE AI LOGIC: ADAPTIVE ANALYSIS ---

export const generateVideoAnalysis = async (video: TikTokVideo, signal?: AbortSignal): Promise<ContentAnalysis> => {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  
  let mediaBase64: string | null = null;
  let mimeType = "";
  let mode: 'video' | 'image' = 'video';

  // 1. Try to download Video first (Best Quality)
  if (video.downloadUrl) {
      console.log("Attempting to download VIDEO content...");
      try {
          const blob = await fetchBinaryWithProxyFallback(video.downloadUrl, signal);
          if (blob && blob.size < 25 * 1024 * 1024) { 
              mediaBase64 = await blobToBase64(blob);
              mimeType = "video/mp4";
              mode = 'video';
          }
      } catch (err) { console.warn("Video download failed.", err); }
  }

  // 2. If Video failed or no download URL (Oembed), Fallback to Image (Thumbnail)
  if (!mediaBase64 && video.thumbnail) {
      console.log("Fallback to IMAGE (Thumbnail) content...");
      try {
          const blob = await fetchBinaryWithProxyFallback(video.thumbnail, signal);
          if (blob) {
              mediaBase64 = await blobToBase64(blob);
              // Handle potential jpg/png
              mimeType = blob.type.startsWith('image/') ? blob.type : 'image/jpeg'; 
              mode = 'image';
          }
      } catch (err) { console.warn("Image download failed.", err); }
  }

  try {
    const commonInstructions = `
      ROLE: Bạn là Chuyên Gia Gỡ Băng (Professional Transcriptionist) và Chuyên Gia Phân Tích Pháp Y (Forensic Analyst).

      NHIỆM VỤ TỐI THƯỢNG: BẢO TOÀN DỮ LIỆU GỐC.

      QUY TẮC CẤM (NEGATIVE CONSTRAINTS) - NẾU VI PHẠM SẼ BỊ PHẠT NẶNG:
      1. KHÔNG thêm bớt nội dung. Video có gì ghi nấy.
      2. KHÔNG tự bịa lời thoại (hallucinate) nếu không nghe rõ.
      3. KHÔNG tóm tắt. Phải ghi nguyên văn (Verbatim).
      4. KHÔNG thêm Intro/Outro nếu video không có.
    `;

    // Prompt specifically tailored for VIDEO (Audio + Visual)
    const videoPrompt = `
      CONTEXT: Bạn đang xem một video TikTok có âm thanh.
      
      YÊU CẦU CHO SCRIPT TABLE (QUAN TRỌNG NHẤT):
      - Cột 'audio': Ghi lại CHÍNH XÁC từng từ người nói. Bao gồm cả từ đệm (à, ừ), từ sai ngữ pháp, phương ngữ. 
      - Nếu là nhạc: Ghi [Nhạc nền: Tên bài/Mô tả]. KHÔNG bịa lời bài hát nếu không có ca sĩ hát.
      - Nếu không có tiếng người: Ghi [Không có lời thoại].
      - Chia đoạn (Scene) dựa trên mỗi lần chuyển cảnh (Cut) hoặc thay đổi nội dung chính.
      
      YÊU CẦU PHÂN TÍCH:
      - Đánh giá Hook Score dựa trên 3s đầu tiên thực tế của video.
      - Phân tích Viral Score dựa trên chất lượng thực tế.
    `;

    // Prompt specifically tailored for IMAGE/THUMBNAIL (No Audio)
    const imagePrompt = `
      CONTEXT: Bạn CHỈ đang xem ảnh Thumbnail hoặc Poster của video. Bạn KHÔNG có quyền truy cập vào file video hoặc âm thanh.
      
      CẢNH BÁO QUAN TRỌNG:
      - VÌ BẠN KHÔNG NGHE ĐƯỢC ÂM THANH: Bạn TUYỆT ĐỐI KHÔNG được bịa ra kịch bản (Script Table). 
      - Script Table phải trả về mảng rỗng [] hoặc ghi chú: "Không thể phân tích lời thoại do chỉ có hình ảnh thumbnail".
      - Tập trung phân tích Visual Hook, Text trên ảnh, và dự đoán nội dung qua Tiêu đề.
    `;

    const finalSystemInstruction = commonInstructions + (mode === 'video' ? videoPrompt : imagePrompt);
    
    const parts: any[] = [];
    if (mediaBase64) {
        parts.push({
            inlineData: {
                mimeType: mimeType,
                data: mediaBase64
            }
        });
    }
    parts.push({ text: `Phân tích video/ảnh này. Tiêu đề: "${video.title}". Tác giả: ${video.author}` });

    return await callGeminiWithRetry(async () => {
        const response = await genAI.models.generateContent({
            model: "gemini-2.5-flash",
            contents: { parts: parts },
            config: {
                systemInstruction: finalSystemInstruction,
                temperature: 0.0, // ZERO temperature for Maximum Determinism (Fact-based only)
                responseMimeType: "application/json",
                responseSchema: {
                type: Type.OBJECT,
                properties: {
                    summary: { type: Type.STRING, description: "Tóm tắt ngắn gọn." },
                    niche: { type: Type.STRING, description: "Ngách cụ thể." },
                    hookScore: { type: Type.INTEGER, description: "Điểm 3 giây đầu (1-10)." },
                    hookAnalysis: { type: Type.STRING, description: "Phân tích Hook." },
                    structure: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Cấu trúc video." },
                    
                    scriptTable: {
                    type: Type.ARRAY,
                    items: {
                        type: Type.OBJECT,
                        properties: {
                        scene: { type: Type.STRING, description: "Mốc thời gian (VD: 0:00-0:05)" },
                        visual: { type: Type.STRING, description: "Mô tả hình ảnh/hành động." },
                        audio: { type: Type.STRING, description: "NGUYÊN VĂN LỜI THOẠI. Nếu mode là Image, để trống." }
                        },
                        required: ["scene", "visual", "audio"]
                    }
                    },
                    
                    style: { type: Type.STRING, description: "Phong cách." },
                    voice: { type: Type.STRING, description: "Tone mood." },
                    visualHooks: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Yếu tố thị giác." },
                    viralScore: { type: Type.INTEGER, description: "Điểm Viral (1-10)." },
                    improvementTips: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Lời khuyên cải thiện." }
                },
                required: ["summary", "niche", "hookScore", "hookAnalysis", "structure", "scriptTable", "style", "voice", "visualHooks", "viralScore", "improvementTips"]
                }
            }
        });

        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        if (response.text) return JSON.parse(response.text) as ContentAnalysis;
        throw new Error("Empty response");
    });

  } catch (error: any) {
    if (error.name === 'AbortError') throw error;
    console.error("Analysis Error:", error);
    
    return {
      summary: "Không thể phân tích chi tiết nội dung này do hạn chế quyền truy cập dữ liệu (DRM/Private).", 
      niche: "Unknown", hookScore: 0, hookAnalysis: "Không có dữ liệu", structure: [], 
      scriptTable: [{scene: "N/A", visual: "Không thể tải video", audio: "Không thể tải âm thanh"}],
      style: "N/A", voice: "N/A", visualHooks: [], viralScore: 0, 
      improvementTips: ["Vui lòng kiểm tra lại quyền riêng tư của video", "Thử lại với một video khác"]
    };
  }
};

// ... (Keep existing Channel & Batch functions as is) ...
export const generateBatchSummary = async (items: {video: TikTokVideo, analysis: ContentAnalysis}[], signal?: AbortSignal): Promise<BatchSummaryAnalysis> => {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  try {
    const batchSummaryText = items.map((item, index) => `
      Video ${index + 1}:
      - Title: "${item.video.title}"
      - Score: Viral ${item.analysis?.viralScore}/10
      - Style: ${item.analysis?.style}
      - Summary: ${item.analysis?.summary}
    `).join('\n---\n');

    const prompt = `
      ROLE: Giám Đốc Chiến Lược Nội Dung (Strategic Content Director).
      NHIỆM VỤ: Tổng hợp báo cáo từ dữ liệu ${items.length} video.
      DỮ LIỆU:
      ${batchSummaryText}
      YÊU CẦU:
      1. Pattern Recognition: Tìm ra công thức chung của các video điểm cao (Winning Patterns).
      2. Critical Analysis: Chỉ ra điểm yếu chí mạng của các video điểm thấp.
      3. Actionable Strategy: Đề xuất chiến lược nội dung 30 ngày tới dựa trên Insight thực tế này.
      Output JSON (Tiếng Việt).
    `;

    return await callGeminiWithRetry(async () => {
        const response = await genAI.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: {
            type: Type.OBJECT,
            properties: {
                username: { type: Type.STRING },
                healthScore: { type: Type.INTEGER },
                healthAnalysis: { type: Type.STRING },
                channelStyle: { type: Type.STRING },
                channelVoice: { type: Type.STRING },
                channelVisuals: { type: Type.ARRAY, items: { type: Type.STRING } },
                contentCategories: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: {type:Type.STRING}, percentage: {type:Type.NUMBER}, description: {type:Type.STRING} } } },
                productsServices: { type: Type.ARRAY, items: { type: Type.STRING } },
                contentPillars: { type: Type.ARRAY, items: { type: Type.STRING } },
                audiencePersona: { type: Type.STRING },
                winningFormula: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { videoId: {type:Type.STRING}, title: {type:Type.STRING}, reason: {type:Type.STRING}, performance: {type:Type.STRING} } } },
                weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
                strategicAdvice: { type: Type.ARRAY, items: { type: Type.STRING } }
            },
            required: ["username", "healthScore", "healthAnalysis", "channelStyle", "channelVoice", "channelVisuals", "contentCategories", "productsServices", "contentPillars", "audiencePersona", "winningFormula", "weaknesses", "strategicAdvice"]
            }
        }
        });

        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        if (response.text) {
            const result = JSON.parse(response.text) as BatchSummaryAnalysis;
            const sortedByViral = [...items].sort((a, b) => (b.analysis?.viralScore || 0) - (a.analysis?.viralScore || 0));
            result.topVideos = sortedByViral.slice(0, 6).map(i => i.video);
            return result;
        }
        throw new Error("Empty response");
    });
  } catch (error: any) {
     if (error.name === 'AbortError') throw error;
     throw error;
  }
};

export const generateChannelAnalysis = async (username: string, videos: TikTokVideo[], signal?: AbortSignal): Promise<ChannelAnalysis> => {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  try {
    const sortedVideos = [...videos].sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
    const top50Videos = sortedVideos.slice(0, 50); 
    const videoDataSummary = top50Videos.map((v, index) => 
      `Vid${index+1}: "${v.title}" (Views: ${v.playCount})`
    ).join('\n');

    const prompt = `
      ROLE: Chuyên Gia Audit Kênh TikTok (Channel Auditor).
      NHIỆM VỤ: Phân tích kênh @${username} dựa trên dữ liệu metadata của 50 video gần nhất.
      DỮ LIỆU:
      ${videoDataSummary}
      YÊU CẦU:
      - Đánh giá sức khỏe kênh dựa trên sự ổn định của View (Consistency).
      - Xác định tuyến nội dung (Pillars) mà kênh đang theo đuổi.
      - Tìm ra công thức chiến thắng của các video nhiều view nhất.
      Output JSON (Tiếng Việt).
    `;

    return await callGeminiWithRetry(async () => {
        const response = await genAI.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: {
            type: Type.OBJECT,
            properties: {
                username: { type: Type.STRING },
                healthScore: { type: Type.INTEGER },
                healthAnalysis: { type: Type.STRING },
                channelStyle: { type: Type.STRING },
                channelVoice: { type: Type.STRING },
                channelVisuals: { type: Type.ARRAY, items: { type: Type.STRING } },
                contentCategories: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { name: {type:Type.STRING}, percentage: {type:Type.NUMBER}, description: {type:Type.STRING} } } },
                productsServices: { type: Type.ARRAY, items: { type: Type.STRING } },
                contentPillars: { type: Type.ARRAY, items: { type: Type.STRING } },
                audiencePersona: { type: Type.STRING },
                winningFormula: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { videoId: {type:Type.STRING}, title: {type:Type.STRING}, reason: {type:Type.STRING}, performance: {type:Type.STRING} } } },
                weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
                strategicAdvice: { type: Type.ARRAY, items: { type: Type.STRING } }
            },
            required: ["username", "healthScore", "healthAnalysis", "channelStyle", "channelVoice", "channelVisuals", "contentCategories", "productsServices", "contentPillars", "audiencePersona", "winningFormula", "weaknesses", "strategicAdvice"]
            }
        }
        });

        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        if (response.text) {
            const result = JSON.parse(response.text) as ChannelAnalysis;
            result.topVideos = sortedVideos.slice(0, 6); 
            return result;
        }
        throw new Error("Empty response");
    });
  } catch (error: any) {
    if (error.name === 'AbortError') throw error;
    return {
        username, healthScore: 50, healthAnalysis: "Lỗi kết nối AI (Quá tải).", channelStyle: "N/A", channelVoice: "N/A", channelVisuals: [], contentCategories: [], productsServices: [], contentPillars: [], audiencePersona: "N/A", winningFormula: [], topVideos: [], weaknesses: [], strategicAdvice: []
    };
  }
};
