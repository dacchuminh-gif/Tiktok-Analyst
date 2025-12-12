
import React, { useState, useRef } from 'react';
import { TikTokVideo } from '../types';
import { searchTikTokVideos, generateSearchKeywords, aiRankVideoRelevance, RankedVideo } from '../services/geminiService';
import { VideoPlayerModal } from './VideoPlayerModal'; // Import new Modal

interface DiscoveryModeProps {
    onAnalyzeSelected: (videos: TikTokVideo[]) => void;
}

type SortOption = 'relevance' | 'views' | 'likes' | 'comments' | 'shares';

// Updated suggestions focusing on Baby, Hygiene, Family topics
const SUGGESTIONS = [
    "Tắm cho bé sơ sinh", "Dung dịch vệ sinh phụ nữ", "Ăn dặm kiểu Nhật", 
    "Chăm sóc mẹ sau sinh", "Nhạc ru bé ngủ", "Review bỉm sữa", 
    "Đồ chơi phát triển trí tuệ", "Mẹo vặt gia đình", "Yoga bầu"
];

export const DiscoveryMode: React.FC<DiscoveryModeProps> = ({ onAnalyzeSelected }) => {
    const [searchMode, setSearchMode] = useState<'keyword' | 'script'>('keyword');
    const [keyword, setKeyword] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [loadingMessage, setLoadingMessage] = useState<string>('');
    const [results, setResults] = useState<RankedVideo[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [sortBy, setSortBy] = useState<SortOption>('relevance');
    const [error, setError] = useState<string | null>(null);
    const [generatedKeywords, setGeneratedKeywords] = useState<string | null>(null); 
    
    // State to control video playback
    const [playingVideo, setPlayingVideo] = useState<TikTokVideo | null>(null);

    const abortControllerRef = useRef<AbortController | null>(null);

    const handleSearch = async (searchTerm: string = keyword) => {
        if (!searchTerm.trim()) return;
        
        setIsLoading(true);
        setError(null);
        setResults([]);
        setSelectedIds(new Set());
        setGeneratedKeywords(null);
        setKeyword(searchTerm);
        
        // Reset sort to relevance for script mode, views for keyword mode
        setSortBy(searchMode === 'script' ? 'relevance' : 'views');

        setLoadingMessage(searchMode === 'script' ? 'AI đang đọc hiểu kịch bản...' : 'Đang tìm kiếm...');

        if (abortControllerRef.current) abortControllerRef.current.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
            let finalQuery = searchTerm;

            // --- STEP 1: KEYWORD GENERATION ---
            if (searchMode === 'script') {
                 try {
                     const aiRes = await generateSearchKeywords(searchTerm);
                     finalQuery = aiRes.searchQuery;
                     setGeneratedKeywords(aiRes.searchQuery);
                     setLoadingMessage(`Đang tìm với từ khóa: "${aiRes.searchQuery}"...`);
                 } catch (e) {
                     console.warn("AI keyword gen failed, using raw input");
                 }
            }

            // --- STEP 2: FETCH VIDEOS (BROAD SEARCH) ---
            const videos = await searchTikTokVideos(finalQuery, controller.signal);
            if (videos.length === 0) {
                setError("Không tìm thấy video nào. Vui lòng thử từ khóa/kịch bản khác.");
                setIsLoading(false);
                return;
            }

            // --- STEP 3: AI RE-RANKING (FILTERING) ---
            if (searchMode === 'script') {
                setLoadingMessage(`AI đang lọc ${videos.length} video để tìm nội dung sát nhất với kịch bản...`);
                
                // Call Re-ranker
                const rankedVideos = await aiRankVideoRelevance(searchTerm, videos, controller.signal);
                setResults(rankedVideos); // Results are already sorted by relevanceScore
            } else {
                // Regular keyword search: just sort by views default
                setResults(sortVideos(videos as RankedVideo[], 'views'));
            }

        } catch (err: any) {
            if (err.name !== 'AbortError') {
                setError(err.message);
            }
        } finally {
            if (!controller.signal.aborted) {
                setIsLoading(false);
                setLoadingMessage('');
            }
        }
    };

    const sortVideos = (videos: RankedVideo[], criterion: SortOption): RankedVideo[] => {
        return [...videos].sort((a, b) => {
            if (criterion === 'relevance') return (b.relevanceScore || 0) - (a.relevanceScore || 0);
            if (criterion === 'views') return (b.playCount || 0) - (a.playCount || 0);
            if (criterion === 'likes') return (b.diggCount || 0) - (a.diggCount || 0);
            if (criterion === 'comments') return (b.commentCount || 0) - (a.commentCount || 0);
            if (criterion === 'shares') return (b.shareCount || 0) - (a.shareCount || 0);
            return 0;
        });
    };

    const handleSortChange = (newSort: SortOption) => {
        setSortBy(newSort);
        setResults(prev => sortVideos(prev, newSort));
    };

    const toggleSelection = (video: TikTokVideo) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(video.id)) next.delete(video.id);
            else next.add(video.id);
            return next;
        });
    };

    const toggleSelectAll = () => {
        if (selectedIds.size === results.length) {
            setSelectedIds(new Set());
        } else {
            const allIds = new Set(results.map(v => v.id));
            setSelectedIds(allIds);
        }
    };

    const formatNumber = (num?: number) => {
        if (!num) return '0';
        if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
        if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
        return num.toLocaleString('vi-VN');
    };

    const handleAnalyzeSingle = (video: TikTokVideo) => {
        onAnalyzeSelected([video]);
    };

    const handleSubmit = () => {
        const selectedVideos = results.filter(v => selectedIds.has(v.id));
        onAnalyzeSelected(selectedVideos);
    };

    const extractHashtags = (title: string) => {
        const hashtags = title.match(/#[a-zA-Z0-9_\u00C0-\u00FF]+/g);
        // Returns full string of hashtags joined by space
        return hashtags ? hashtags.join(' ') : '---'; 
    };

    return (
        <div className="w-full animate-in fade-in slide-in-from-top-4 duration-500">
            
            {/* Video Player Modal */}
            {playingVideo && (
                <VideoPlayerModal 
                    video={playingVideo} 
                    onClose={() => setPlayingVideo(null)} 
                />
            )}
            
            {/* 1. HERO SEARCH SECTION - Highlighted Box */}
            <div className="bg-gradient-to-r from-[#143d29] via-[#1a4a33] to-[#0f3020] p-8 md:p-10 rounded-3xl shadow-xl mb-12 relative overflow-hidden border border-[#2e6b4e]/30">
                {/* Decoration */}
                <div className="absolute top-0 right-0 w-80 h-80 bg-white/5 rounded-full blur-3xl -mr-20 -mt-20 pointer-events-none"></div>
                <div className="absolute bottom-0 left-0 w-56 h-56 bg-emerald-500/10 rounded-full blur-3xl -ml-16 -mb-16 pointer-events-none"></div>

                <div className="relative z-10">
                    <h2 className="text-2xl md:text-3xl font-bold text-white mb-6 flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-[#2e6b4e]/30 flex items-center justify-center backdrop-blur-sm shadow-inner border border-white/10">
                            <i className="fa-regular fa-compass text-emerald-300 text-xl"></i> 
                        </div>
                        Khám Phá & Nghiên Cứu Content
                    </h2>

                    {/* Mode Toggles */}
                    <div className="flex gap-4 mb-4">
                        <button 
                            onClick={() => { setSearchMode('keyword'); setKeyword(''); setError(null); }}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all border ${searchMode === 'keyword' ? 'bg-white text-emerald-800 border-white' : 'bg-white/10 text-white/70 border-white/10 hover:bg-white/20'}`}
                        >
                            <i className="fa-solid fa-magnifying-glass mr-2"></i>Tìm theo Từ Khóa
                        </button>
                        <button 
                            onClick={() => { setSearchMode('script'); setKeyword(''); setError(null); }}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all border ${searchMode === 'script' ? 'bg-white text-emerald-800 border-white' : 'bg-white/10 text-white/70 border-white/10 hover:bg-white/20'}`}
                        >
                            <i className="fa-solid fa-file-pen mr-2"></i>Tìm theo Kịch Bản/Mô Tả
                        </button>
                    </div>

                    {/* Search Input Group */}
                    <div className="flex flex-col md:flex-row gap-3 relative max-w-4xl items-start">
                        <div className="relative flex-1 w-full group">
                            {searchMode === 'keyword' ? (
                                <>
                                    <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-gray-400 text-lg group-focus-within:text-emerald-600 transition-colors"></i>
                                    <input
                                        type="text"
                                        placeholder="Nhập chủ đề (VD: tắm cho bé, ăn dặm, vệ sinh phụ nữ)..."
                                        className="w-full bg-white text-gray-900 pl-14 pr-4 py-4 rounded-xl text-lg font-medium shadow-lg focus:outline-none focus:ring-4 focus:ring-[#2e6b4e]/50 transition-all placeholder-gray-400 border-0"
                                        value={keyword}
                                        onChange={(e) => setKeyword(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                                    />
                                </>
                            ) : (
                                <>
                                    <i className="fa-solid fa-pen-nib absolute left-5 top-6 text-gray-400 text-lg group-focus-within:text-emerald-600 transition-colors"></i>
                                    <textarea
                                        placeholder="Mô tả ý tưởng của bạn (VD: Video hài hước về vợ chồng tranh luận ai rửa bát, kết thúc bất ngờ, có nhạc nền vui nhộn)..."
                                        className="w-full bg-white text-gray-900 pl-14 pr-4 py-4 rounded-xl text-base font-medium shadow-lg focus:outline-none focus:ring-4 focus:ring-[#2e6b4e]/50 transition-all placeholder-gray-400 border-0 min-h-[100px]"
                                        value={keyword}
                                        onChange={(e) => setKeyword(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSearch())}
                                    />
                                </>
                            )}
                        </div>
                        <button
                            onClick={() => handleSearch()}
                            disabled={isLoading || !keyword}
                            className={`px-8 py-4 rounded-xl font-bold text-lg transition-all flex items-center justify-center gap-2 whitespace-nowrap shadow-lg border border-white/10 h-full ${
                                isLoading || !keyword
                                    ? 'bg-gray-700/50 text-gray-400 cursor-not-allowed'
                                    : 'bg-[#27ae60] hover:bg-[#2ecc71] text-white hover:scale-105 active:scale-95 shadow-green-900/50'
                            }`}
                            style={{ height: searchMode === 'script' ? '100px' : 'auto' }}
                        >
                            {isLoading ? (
                                <div className="flex flex-col items-center gap-1">
                                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                                </div>
                            ) : "Tìm Kiếm"}
                        </button>
                    </div>

                     {/* Suggestions (Only show in keyword mode for cleaner UI in script mode) */}
                     {searchMode === 'keyword' && (
                        <div className="mt-6">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                                <span className="text-emerald-200/80 font-medium mr-1 text-xs uppercase tracking-wider"><i className="fa-solid fa-wand-magic-sparkles mr-1"></i> Gợi ý:</span>
                                {SUGGESTIONS.map((s) => (
                                    <button 
                                        key={s}
                                        onClick={() => handleSearch(s)}
                                        className="bg-white/5 hover:bg-white/15 text-emerald-50 px-3 py-1.5 rounded-lg border border-white/10 transition-colors text-xs font-medium backdrop-blur-sm hover:border-emerald-400/30"
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* AI Generated Keyword Feedback */}
            {generatedKeywords && !isLoading && !error && (
                <div className="mb-6 mx-2 animate-in fade-in slide-in-from-top-2">
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-center gap-3 shadow-sm">
                        <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 flex-shrink-0">
                            <i className="fa-solid fa-robot"></i>
                        </div>
                        <div>
                            <p className="text-xs text-emerald-600 font-bold uppercase tracking-wide">AI Smart Search</p>
                            <p className="text-gray-700 text-sm">
                                Hệ thống đã tìm kiếm với từ khóa: <span className="font-bold text-gray-900">"{generatedKeywords}"</span>. 
                                {searchMode === 'script' && " Sau đó đã Re-rank (sắp xếp lại) kết quả dựa trên độ khớp với kịch bản gốc."}
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {isLoading && (
                <div className="text-center py-12 animate-pulse">
                     <i className="fa-solid fa-magnifying-glass fa-bounce text-4xl text-emerald-500 mb-4 opacity-50"></i>
                     <p className="text-gray-500 font-medium">{loadingMessage || 'Đang tìm kiếm...'}</p>
                </div>
            )}

            {error && (
                <div className="p-8 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-300 mb-8">
                     <i className="fa-solid fa-ghost text-4xl text-gray-300 mb-2"></i>
                     <p className="text-gray-500">{error}</p>
                </div>
            )}

            {/* 2. RESULTS TABLE */}
            {results.length > 0 && !isLoading && (
                <div className="animate-in fade-in slide-in-from-bottom-4">
                    {/* Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-4 px-2">
                        <div className="text-gray-600 font-medium">
                            Tìm thấy <span className="font-bold text-gray-900">{results.length}</span> kết quả
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                            <span className="text-gray-500 mr-1">Sắp xếp:</span>
                            
                            {/* NEW: Relevance Sort Option (Only available in Script Mode) */}
                            {searchMode === 'script' && (
                                <button
                                    onClick={() => handleSortChange('relevance')}
                                    className={`px-3 py-1.5 rounded-lg border transition-all flex items-center gap-1 ${
                                        sortBy === 'relevance' 
                                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-bold' 
                                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                                    }`}
                                >
                                    <i className="fa-solid fa-bullseye text-xs"></i> Độ Khớp AI
                                </button>
                            )}

                            {(['views', 'likes', 'comments', 'shares'] as SortOption[]).map((opt) => (
                                <button
                                    key={opt}
                                    onClick={() => handleSortChange(opt)}
                                    className={`px-3 py-1.5 rounded-lg border transition-all capitalize ${
                                        sortBy === opt 
                                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-bold' 
                                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                                    }`}
                                >
                                    {opt}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Table Container */}
                    <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-visible mb-12">
                        <div className="overflow-x-auto overflow-y-visible">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50/80 border-b border-gray-200 text-xs uppercase text-gray-500 font-bold tracking-wider">
                                        <th className="p-4 w-10 text-center">
                                            <input 
                                                type="checkbox" 
                                                className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                                checked={selectedIds.size === results.length && results.length > 0}
                                                onChange={toggleSelectAll}
                                            />
                                        </th>
                                        {/* Reduced Width for Video Column */}
                                        <th className="p-4 w-[240px] max-w-[240px]">Video & Metadata</th>
                                        
                                        {/* Full Hashtags Column - Allow Wrapping */}
                                        <th className="p-4 w-[200px] min-w-[180px]">Phong Cách (Hashtags)</th>
                                        
                                        <th className="p-4 text-center">Thời Lượng</th>
                                        
                                        {/* Split Performance Columns */}
                                        <th className="p-4 text-right min-w-[80px]">Lượt Xem</th>
                                        <th className="p-4 text-right min-w-[80px]">Thích</th>
                                        <th className="p-4 text-right min-w-[80px]">Bình Luận</th>
                                        <th className="p-4 text-right min-w-[80px]">Chia Sẻ</th>

                                        <th className="p-4 w-32 text-center">Hành Động</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {results.map((video) => {
                                        const isSelected = selectedIds.has(video.id);
                                        const hashtags = extractHashtags(video.title);
                                        
                                        return (
                                            <tr 
                                                key={video.id} 
                                                onClick={() => toggleSelection(video)}
                                                className={`group transition-colors cursor-pointer relative ${
                                                    isSelected ? 'bg-emerald-50/60 hover:bg-emerald-50' : 'hover:bg-gray-50'
                                                }`}
                                            >
                                                <td className="p-4 text-center" onClick={(e) => e.stopPropagation()}>
                                                    <input 
                                                        type="checkbox" 
                                                        className="w-4 h-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                                                        checked={isSelected}
                                                        onChange={() => toggleSelection(video)}
                                                    />
                                                </td>
                                                <td className="p-4 w-[240px] max-w-[240px]">
                                                    <div className="flex gap-3 items-start">
                                                        {/* Thumbnail with Zoom Effect */}
                                                        <div className="relative w-16 h-24 flex-shrink-0 group/thumb">
                                                            <div className="w-full h-full rounded-lg overflow-hidden bg-gray-200 border border-gray-100 relative z-10 transition-all duration-300 origin-center group-hover/thumb:scale-[3.0] group-hover/thumb:z-50 group-hover/thumb:shadow-2xl group-hover/thumb:rounded-xl group-hover/thumb:border-emerald-400 group-hover/thumb:ring-2 group-hover/thumb:ring-white">
                                                                <img src={video.coverUrl} alt="" className="w-full h-full object-cover" />
                                                                {/* Overlay Play Icon on hover */}
                                                                <div 
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setPlayingVideo(video);
                                                                    }}
                                                                    className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition-opacity cursor-pointer"
                                                                >
                                                                    <div className="w-8 h-8 rounded-full bg-white/90 flex items-center justify-center shadow-lg">
                                                                         <i className="fa-solid fa-play text-emerald-600 text-sm ml-0.5"></i>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="flex flex-col gap-1 min-w-0">
                                                            {/* AI RELEVANCE MATCH DISPLAY */}
                                                            {searchMode === 'script' && video.relevanceScore !== undefined && video.relevanceScore > 70 && (
                                                                <div className="mb-1">
                                                                    <span className="inline-flex items-center gap-1 bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-[10px] px-1.5 py-0.5 rounded font-bold shadow-sm">
                                                                        <i className="fa-solid fa-check-double text-[9px]"></i> {video.relevanceScore}% Khớp
                                                                    </span>
                                                                </div>
                                                            )}

                                                            <p className="text-xs font-bold text-gray-900 line-clamp-2 leading-snug group-hover:text-emerald-700 transition-colors" title={video.title}>
                                                                {video.title.replace(/#[^ ]+/g, '')}
                                                            </p>
                                                            <div className="flex items-center gap-1.5 mt-1">
                                                                <div className="w-4 h-4 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 text-[9px]">
                                                                    <i className="fa-solid fa-user"></i>
                                                                </div>
                                                                <span className="text-[11px] font-medium text-gray-600 truncate">{video.author}</span>
                                                            </div>
                                                            
                                                            {/* Nút Xem Video */}
                                                            <button 
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setPlayingVideo(video);
                                                                }}
                                                                className="mt-2 text-[10px] text-white bg-gray-900 hover:bg-black inline-flex items-center gap-1.5 w-fit px-2.5 py-1 rounded shadow-sm transition-all hover:scale-105"
                                                            >
                                                                <i className="fa-solid fa-circle-play text-emerald-400"></i> Xem Video
                                                            </button>
                                                        </div>
                                                    </div>
                                                    
                                                    {/* Explain why it matched (if available) */}
                                                    {searchMode === 'script' && video.matchReason && video.relevanceScore && video.relevanceScore > 60 && (
                                                        <div className="mt-2 bg-emerald-50/50 p-1.5 rounded border border-emerald-100 text-[10px] text-emerald-800 leading-tight italic">
                                                            "{video.matchReason}"
                                                        </div>
                                                    )}
                                                </td>
                                                
                                                {/* Phong Cách (Hashtags) - Full text wrap */}
                                                <td className="p-4 align-top w-[200px] min-w-[180px]">
                                                    <p className="text-xs text-indigo-700 font-medium leading-relaxed whitespace-normal break-words">
                                                        {hashtags}
                                                    </p>
                                                </td>

                                                <td className="p-4 text-center whitespace-nowrap text-sm text-gray-600 font-mono align-top pt-5">
                                                    {video.duration}s
                                                </td>

                                                {/* Stats Split Columns */}
                                                <td className="p-4 text-right whitespace-nowrap align-top pt-5">
                                                    <span className="text-sm font-bold text-gray-900 block">
                                                        {formatNumber(video.playCount)}
                                                    </span>
                                                    <span className="text-[10px] text-gray-400">View</span>
                                                </td>
                                                
                                                <td className="p-4 text-right whitespace-nowrap align-top pt-5">
                                                    <span className="text-sm font-medium text-pink-600 block">
                                                        {formatNumber(video.diggCount)}
                                                    </span>
                                                </td>

                                                <td className="p-4 text-right whitespace-nowrap align-top pt-5">
                                                    <span className="text-sm font-medium text-blue-600 block">
                                                        {formatNumber(video.commentCount)}
                                                    </span>
                                                </td>

                                                <td className="p-4 text-right whitespace-nowrap align-top pt-5">
                                                    <span className="text-sm font-medium text-gray-600 block">
                                                        {formatNumber(video.shareCount)}
                                                    </span>
                                                </td>

                                                {/* Action - Analyze Button */}
                                                <td className="p-4 text-center align-middle" onClick={(e) => e.stopPropagation()}>
                                                    <button 
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleAnalyzeSingle(video);
                                                        }}
                                                        className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-md hover:shadow-lg transition-all active:scale-95 text-xs font-bold flex items-center justify-center gap-1.5"
                                                    >
                                                        <i className="fa-solid fa-microscope"></i> Phân Tích
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
            
            {/* Sticky Action Footer */}
            {selectedIds.size > 0 && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 animate-in slide-in-from-bottom-10 fade-in duration-300 w-[90%] md:w-auto">
                    <button 
                        onClick={handleSubmit}
                        className="w-full md:w-auto bg-gray-900 text-white pl-6 pr-2 py-2 rounded-full shadow-2xl flex items-center justify-between md:justify-start gap-4 hover:bg-black transition-all hover:scale-105 ring-4 ring-white/50"
                    >
                        <div className="flex flex-col items-start">
                            <span className="text-xs text-gray-400 font-medium">Đã chọn {selectedIds.size} video</span>
                            <span className="text-sm font-bold text-white">Phân Tích Hàng Loạt</span>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-emerald-600 flex items-center justify-center">
                            <i className="fa-solid fa-layer-group"></i>
                        </div>
                    </button>
                </div>
            )}
        </div>
    );
};
