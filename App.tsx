
import React, { useState, useEffect, useRef } from 'react';
import { analyzeTikTokLink, generateVideoAnalysis, extractUsername, fetchChannelVideos, generateChannelAnalysis, generateBatchSummary } from './services/geminiService';
import { TikTokVideo, AnalysisHistoryItem, ContentAnalysis, ChannelAnalysis, BatchSummaryAnalysis } from './types';
import { HistoryList } from './components/HistoryList';
import { AnalysisReport } from './components/AnalysisReport';
import { ChannelAnalysisReport } from './components/ChannelAnalysisReport';
import { BatchSummaryReport } from './components/BatchSummaryReport';
import { SettingsModal } from './components/SettingsModal'; // Import new Modal
import { saveToGoogleSheet } from './services/googleSheetService'; // Import save service
import { DiscoveryMode } from './components/DiscoveryMode'; // Import new Discovery Mode

// --- Static Sections (Việt hóa) ---

const LegalSection = ({ title }: { title: string }) => (
  <div className="bg-white border border-gray-200 rounded-xl p-8 animate-in fade-in slide-in-from-bottom-4 shadow-sm">
    <h2 className="text-3xl font-bold mb-6 text-gray-900">{title}</h2>
    <div className="space-y-5 text-base text-gray-700 leading-relaxed font-medium">
      <p>Cập nhật lần cuối: {new Date().toLocaleDateString('vi-VN')}</p>
      <p>Dịch vụ này cho phép phân tích metadata công khai từ TikTok. Chúng tôi không liên kết với TikTok hoặc ByteDance.</p>
      <p>"Điểm Viral" và "Lời khuyên Cải thiện" là ước tính do AI tạo ra và không đảm bảo hiệu suất thực tế.</p>
      <p>Chúng tôi không lưu trữ dữ liệu cá nhân của bạn trên máy chủ của chúng tôi. Mọi xử lý diễn ra trong trình duyệt của bạn.</p>
    </div>
  </div>
);

const Toast = ({ message, type, onClose }: { message: string, type: 'success' | 'error' | 'info', onClose: () => void }) => {
  useEffect(() => {
    const timer = setTimeout(onClose, 3000);
    return () => clearTimeout(timer);
  }, [onClose]);

  const colors = {
    success: 'border-emerald-600/50 bg-emerald-50 text-emerald-900',
    error: 'border-red-600/50 bg-red-50 text-red-900',
    info: 'border-teal-600/50 bg-teal-50 text-teal-900'
  };

  return (
    <div className={`fixed bottom-6 right-6 z-[100] flex items-center gap-4 px-6 py-4 rounded-xl border shadow-lg animate-in slide-in-from-right-full ${colors[type]}`}>
      <i className={`fa-solid text-lg ${type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-triangle-exclamation' : 'fa-info-circle'}`}></i>
      <span className="font-bold text-base">{message}</span>
      <button onClick={onClose} className="ml-2 hover:opacity-70 text-lg"><i className="fa-solid fa-xmark"></i></button>
    </div>
  );
};

// --- Main App ---

const App: React.FC = () => {
  const [currentView, setCurrentView] = useState<'home' | 'terms' | 'privacy'>('home');
  const [url, setUrl] = useState('');
  
  // NOTE: 'discovery' is no longer part of this state as it's always visible in Block 1.
  const [mode, setMode] = useState<'single' | 'batch' | 'channel'>('single');
  const [showSettings, setShowSettings] = useState(false); 
  
  // Analysis State
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStep, setProcessStep] = useState<string>('');
  
  // Ref for AbortController to handle stop functionality
  const abortControllerRef = useRef<AbortController | null>(null);
  
  // Single Results
  const [currentVideo, setCurrentVideo] = useState<TikTokVideo | null>(null);
  const [analysisResult, setAnalysisResult] = useState<ContentAnalysis | null>(null);
  
  // Batch Results
  const [batchResults, setBatchResults] = useState<Array<{video: TikTokVideo, analysis: ContentAnalysis | null, status: 'pending'|'success'|'error'}>>([]);
  const [batchSummary, setBatchSummary] = useState<BatchSummaryAnalysis | null>(null);
  const [savingBatchIds, setSavingBatchIds] = useState<Set<string>>(new Set());
  const [savedBatchIds, setSavedBatchIds] = useState<Set<string>>(new Set());

  // Channel Results
  const [channelAnalysis, setChannelAnalysis] = useState<ChannelAnalysis | null>(null);
  const [channelProfile, setChannelProfile] = useState<{avatar: string, nickname: string} | undefined>(undefined);

  const [history, setHistory] = useState<AnalysisHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string, type: 'success' | 'error' | 'info' } | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('tiktok_analysis_history');
    if (saved) {
        try {
            setHistory(JSON.parse(saved));
        } catch (e) {
            console.error("Failed to parse history");
        }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('tiktok_analysis_history', JSON.stringify(history));
  }, [history]);

  const showToast = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, type });
  };

  const resetState = () => {
    setError(null);
    setCurrentVideo(null);
    setAnalysisResult(null);
    setChannelAnalysis(null);
    setBatchSummary(null);
    setProcessStep('');
    if (mode === 'single') setBatchResults([]);
    setSavingBatchIds(new Set());
    setSavedBatchIds(new Set());
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
        setIsProcessing(false);
        setProcessStep('Đã dừng phân tích.');
        showToast('Đã dừng quá trình phân tích', 'info');
    }
  };

  const handleClearHistory = () => {
    if (window.confirm('Bạn có chắc chắn muốn xóa toàn bộ lịch sử phân tích không? Hành động này không thể hoàn tác.')) {
        setHistory([]);
        localStorage.removeItem('tiktok_analysis_history');
        showToast('Đã xóa toàn bộ lịch sử', 'success');
    }
  };

  const handleSaveBatchItem = async (item: {video: TikTokVideo, analysis: ContentAnalysis}) => {
      const videoId = item.video.id;
      setSavingBatchIds(prev => new Set(prev).add(videoId));
      
      const success = await saveToGoogleSheet({ analysis: item.analysis, video: item.video }, 'video');
      
      setSavingBatchIds(prev => {
          const next = new Set(prev);
          next.delete(videoId);
          return next;
      });

      if (success) {
          setSavedBatchIds(prev => new Set(prev).add(videoId));
          showToast('Đã lưu video vào Google Sheet', 'success');
      } else {
          showToast('Lưu thất bại. Vui lòng thử lại.', 'error');
      }
  };

  const handleGenerateBatchSummary = async () => {
      // Filter only successful items
      const validItems = batchResults.filter(item => item.status === 'success' && item.analysis !== null) as {video: TikTokVideo, analysis: ContentAnalysis}[];
      
      if (validItems.length < 2) {
          showToast('Cần ít nhất 2 video thành công để tạo báo cáo tổng hợp.', 'info');
          return;
      }

      setIsProcessing(true);
      setProcessStep('AI đang tổng hợp báo cáo chiến lược...');
      
      // Abort controller logic specifically for this summary request
      if (abortControllerRef.current) abortControllerRef.current.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
          const summary = await generateBatchSummary(validItems, controller.signal);
          setBatchSummary(summary);
          showToast('Đã tạo báo cáo tổng hợp!', 'success');
          
          // Scroll to summary
          setTimeout(() => {
              const el = document.getElementById('batch-summary-section');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
          }, 100);

      } catch (err: any) {
          if (err.name !== 'AbortError') {
              console.error(err);
              showToast('Không thể tạo báo cáo tổng hợp', 'error');
          }
      } finally {
          setIsProcessing(false);
          setProcessStep('');
      }
  };

  const executeBatchAnalysis = async (videosToAnalyze: TikTokVideo[], signal: AbortSignal) => {
      setIsProcessing(true);
      setBatchResults([]);
      setBatchSummary(null);
      let successCount = 0;
      
      for (let i = 0; i < videosToAnalyze.length; i++) {
          if (signal.aborted) break;

          const videoData = videosToAnalyze[i];
          setProcessStep(`Video ${i + 1}/${videosToAnalyze.length}: Đang tải dữ liệu gốc & phân tích...`);
          
          try {
              // Add delay to be gentle on APIs
              if (i > 0) await new Promise(r => setTimeout(r, 2000));

              // Deep Analysis
              const analysis = await generateVideoAnalysis(videoData, signal);
              
              const item = { video: videoData, analysis: analysis, status: 'success' as const };
              setBatchResults(prev => [...prev, item]);
              successCount++;
          } catch (e: any) {
              if (e.name === 'AbortError') throw e;
              console.error(`Failed index ${i}`, e);
          }
      }
      setIsProcessing(false);
      setProcessStep('');
      showToast(`Đã xử lý xong ${successCount} video.`, 'success');
  };

  // Callback from Discovery Mode
  const handleDiscoveryAnalyze = (selectedVideos: TikTokVideo[]) => {
      if (selectedVideos.length === 0) return;
      
      setMode('batch'); // Switch to batch view to show results
      resetState();
      
      // Start analysis immediately
      if (abortControllerRef.current) abortControllerRef.current.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      
      executeBatchAnalysis(selectedVideos, controller.signal);

      // Scroll to Analysis Section
      setTimeout(() => {
          const el = document.getElementById('analysis-section');
          if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 100);
  };

  const handleAnalyze = async () => {
    // 1. Reset & Setup AbortController
    resetState();
    setCurrentView('home'); 
    
    // Abort any previous running requests just in case
    if (abortControllerRef.current) {
        abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const signal = controller.signal;

    if (!url.trim()) {
      setError('Vui lòng nhập đường dẫn hoặc tên người dùng TikTok');
      showToast('Chưa nhập dữ liệu', 'error');
      return;
    }

    try {
        // --- CHANNEL ANALYSIS MODE ---
        if (mode === 'channel') {
            const username = extractUsername(url);
            if (!username) {
                setError('Không thể tìm thấy Username từ link. Vui lòng nhập dạng @username hoặc link profile.');
                return;
            }

            setIsProcessing(true);
            setProcessStep(`Đang quét kênh @${username}...`);

            // 1. Fetch Videos (Audit 100 videos)
            const channelData = await fetchChannelVideos(username, signal);
            
            if (channelData.videos.length < 3) {
                throw new Error("Kênh này không có đủ video công khai để phân tích hoặc bị ẩn.");
            }

            setProcessStep(`Đã tìm thấy ${channelData.videos.length} video. AI đang Audit...`);
            setChannelProfile(channelData.userProfile);

            // 2. Generate AI Audit
            const audit = await generateChannelAnalysis(username, channelData.videos, signal);
            setChannelAnalysis(audit);

            // 3. Save History
            const newHistoryItem: AnalysisHistoryItem = {
                id: Date.now().toString(),
                analysis: audit,
                type: 'channel',
                timestamp: Date.now(),
                channel: {
                    username: username,
                    avatar: channelData.userProfile?.avatar || 'https://cdn-icons-png.flaticon.com/512/847/847969.png'
                }
            };
            setHistory(prev => [newHistoryItem, ...prev].slice(0, 50));
            showToast('Audit kênh hoàn tất!', 'success');
            setIsProcessing(false);
            setProcessStep('');
            return;
        }

        // --- SINGLE & BATCH VIDEO MODE (Manual Input) ---
        if (mode === 'single') {
            if (!url.includes('tiktok.com')) {
                setError('Vui lòng nhập link TikTok hợp lệ');
                return;
            }

            setIsProcessing(true);
            setProcessStep('Đang lấy thông tin video...');

            const videoData = await analyzeTikTokLink(url, signal);
            if (!videoData) throw new Error("Không tìm thấy video. Vui lòng kiểm tra link.");
            
            setProcessStep('Đang tải dữ liệu video gốc & AI Phân tích (15-30s)...');
            // This is where the heavy lifting happens now
            const analysis = await generateVideoAnalysis(videoData, signal);
            
            setCurrentVideo(videoData);
            setAnalysisResult(analysis);
            
            const newHistoryItem: AnalysisHistoryItem = {
                id: Date.now().toString(),
                video: videoData,
                analysis: analysis,
                type: 'video',
                timestamp: Date.now()
            };
            setHistory(prev => [newHistoryItem, ...prev].slice(0, 50));
            showToast('Phân tích hoàn tất!', 'success');
            setIsProcessing(false);
            setProcessStep('');
        } else if (mode === 'batch') {
            // --- BATCH MODE ---
            const links = url.split(/\r?\n/).map(l => l.trim()).filter(l => l.includes('tiktok.com'));
            if (links.length === 0) {
                setError('Không tìm thấy link TikTok hợp lệ nào trong danh sách.');
                return;
            }
            
            // For batch manual input, we need to fetch metadata for each link first
            const videosToAnalyze: TikTokVideo[] = [];
            setIsProcessing(true);
            
            for (let i = 0; i < links.length; i++) {
                 if (signal.aborted) break;
                 setProcessStep(`Đang kiểm tra link ${i+1}/${links.length}...`);
                 const v = await analyzeTikTokLink(links[i], signal);
                 if (v) videosToAnalyze.push(v);
                 // Small delay
                 await new Promise(r => setTimeout(r, 1000));
            }

            if (videosToAnalyze.length > 0) {
                await executeBatchAnalysis(videosToAnalyze, signal);
            } else {
                throw new Error("Không thể lấy dữ liệu từ các link đã nhập.");
            }
        }

    } catch (err: any) {
        if (err.name === 'AbortError') {
             console.log("Process aborted by user");
        } else {
            setError(err.message || 'Lỗi khi phân tích.');
            showToast('Thất bại', 'error');
        }
    } finally {
        if (!signal.aborted) {
            setIsProcessing(false);
            setProcessStep('');
        }
    }
  };

  const handleSelectHistory = (item: AnalysisHistoryItem) => {
      resetState();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      
      if (item.type === 'channel') {
          setMode('channel');
          setChannelAnalysis(item.analysis as ChannelAnalysis);
          if (item.channel) {
              setChannelProfile({ avatar: item.channel.avatar, nickname: item.channel.username });
          }
      } else {
          setMode('single');
          if (item.video) setCurrentVideo(item.video);
          setAnalysisResult(item.analysis as ContentAnalysis);
      }
  };

  const renderContent = () => {
    switch (currentView) {
      case 'terms': return <LegalSection title="Điều Khoản Dịch Vụ" />;
      case 'privacy': return <LegalSection title="Chính Sách Bảo Mật" />;
      default: return (
        <>
        {/* BLOCK 1: DISCOVERY MODE (Always visible at top) */}
        <DiscoveryMode onAnalyzeSelected={handleDiscoveryAnalyze} />

        {/* BLOCK 2: ANALYSIS TOOLS (Separate block below) */}
        <div id="analysis-section" className="mt-8 flex flex-col items-center animate-in fade-in slide-in-from-bottom-6 duration-700">
            {/* 2a. Tabs */}
            <div className="flex flex-wrap gap-2 mb-6 bg-white/80 p-2 rounded-2xl w-fit backdrop-blur-sm shadow-sm border border-white/60">
                <button 
                    onClick={() => setMode('single')}
                    disabled={isProcessing}
                    className={`px-5 py-2.5 rounded-xl text-sm md:text-base font-bold transition-all flex items-center gap-2 ${mode === 'single' ? 'bg-white text-gray-900 shadow-md ring-1 ring-gray-100' : 'text-gray-500 hover:text-gray-900 hover:bg-white/50'}`}
                >
                    <i className="fa-brands fa-tiktok"></i>1 Video
                </button>
                <button 
                    onClick={() => setMode('batch')}
                    disabled={isProcessing}
                    className={`px-5 py-2.5 rounded-xl text-sm md:text-base font-bold transition-all flex items-center gap-2 ${mode === 'batch' ? 'bg-white text-gray-900 shadow-md ring-1 ring-gray-100' : 'text-gray-500 hover:text-gray-900 hover:bg-white/50'}`}
                >
                    <i className="fa-solid fa-layer-group"></i>Hàng Loạt
                </button>
                <button 
                    onClick={() => setMode('channel')}
                    disabled={isProcessing}
                    className={`px-5 py-2.5 rounded-xl text-sm md:text-base font-bold transition-all flex items-center gap-2 ${mode === 'channel' ? 'bg-white text-emerald-800 shadow-md ring-1 ring-emerald-50' : 'text-gray-500 hover:text-emerald-800 hover:bg-emerald-50/50'}`}
                >
                    <i className="fa-solid fa-users-viewfinder"></i>Audit Kênh
                </button>
            </div>

            {/* 2b. Input Box */}
            <div className="w-full bg-white p-6 rounded-3xl border border-gray-200 shadow-xl shadow-emerald-500/5 transition-all focus-within:ring-4 focus-within:ring-emerald-100">
                <div className="flex flex-col gap-4">
                    <div className="flex-1 relative">
                        {mode === 'batch' ? (
                            <textarea
                                placeholder="Dán danh sách link TikTok (mỗi dòng một link)..."
                                className="w-full bg-gray-50 border border-gray-200 p-5 rounded-2xl text-base text-gray-900 placeholder-gray-400 focus:outline-none focus:border-emerald-600 focus:bg-white transition-colors min-h-[140px]"
                                value={url}
                                onChange={(e) => setUrl(e.target.value)}
                                disabled={isProcessing}
                            />
                        ) : (
                        <>
                            <i className={`fa-solid ${mode === 'channel' ? 'fa-at' : 'fa-link'} absolute left-5 top-1/2 -translate-y-1/2 text-gray-400 text-xl`}></i>
                            <input 
                                type="text"
                                placeholder={mode === 'channel' ? "Nhập tên người dùng (VD: @ngocanhblog) hoặc link profile..." : "Dán link video TikTok tại đây..."}
                                className="w-full bg-gray-50 border border-gray-200 pl-14 pr-12 py-5 rounded-2xl text-base text-gray-900 placeholder-gray-400 focus:outline-none focus:border-emerald-600 focus:bg-white transition-colors"
                                value={url}
                                onChange={(e) => setUrl(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && !isProcessing && handleAnalyze()}
                                disabled={isProcessing}
                            />
                        </>
                        )}
                    
                    {url && mode !== 'batch' && !isProcessing && (
                        <button 
                        onClick={() => setUrl('')}
                        className="absolute right-5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                        >
                        <i className="fa-solid fa-circle-xmark text-lg"></i>
                        </button>
                    )}
                    </div>
                    
                    {isProcessing ? (
                        <button 
                            onClick={handleStop}
                            className="w-full py-5 rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all shadow-lg bg-red-50 text-red-600 border border-red-100 hover:bg-red-100 hover:shadow-red-200"
                        >
                            <div className="w-6 h-6 border-3 border-red-200 border-t-red-600 rounded-full animate-spin"></div>
                            <span className="text-base flex-1 text-center">{processStep}</span>
                            <span className="px-3 py-1 bg-red-100 rounded-lg text-sm font-bold flex items-center gap-2">
                                <i className="fa-solid fa-stop"></i> Dừng
                            </span>
                        </button>
                    ) : (
                        <button 
                            onClick={handleAnalyze}
                            disabled={!url}
                            className={`w-full py-5 rounded-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all shadow-lg active:scale-[0.98] ${
                                !url
                                ? 'bg-gray-200 text-gray-400 cursor-not-allowed shadow-none' 
                                : 'bg-gradient-to-r from-emerald-700 to-teal-700 text-white hover:shadow-emerald-700/30'
                            }`}
                        >
                            <i className="fa-solid fa-wand-magic-sparkles text-xl"></i>
                            <span>
                                {mode === 'channel' ? 'Audit Kênh Ngay' : mode === 'batch' ? 'Xử Lý Danh Sách' : 'Phân Tích Ngay'}
                            </span>
                        </button>
                    )}
                </div>
            </div>
        </div>

        {error && (
          <div className="mt-8 p-5 bg-red-50 border border-red-200 rounded-xl text-red-700 text-base text-center animate-in fade-in slide-in-from-top-2 flex items-center justify-center gap-2 font-medium">
            <i className="fa-solid fa-circle-exclamation"></i>
            {error}
          </div>
        )}

        {/* Results Area */}
        <div className="mt-12 space-y-10">
            {/* 1. Video Analysis Report */}
            {mode === 'single' && currentVideo && analysisResult && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    <div className="flex items-center gap-5 mb-6 px-2">
                        <img 
                            src={currentVideo.author.startsWith('http') ? currentVideo.author : currentVideo.thumbnail} 
                            className="w-16 h-16 rounded-full border-2 border-white shadow-md object-cover" 
                            alt="avatar"
                            onError={(e) => {
                                (e.target as HTMLImageElement).src = currentVideo.thumbnail;
                            }}
                        />
                        <div>
                            <h3 className="text-gray-900 font-bold text-xl line-clamp-1">{currentVideo.title}</h3>
                            <p className="text-gray-600 text-base font-medium">{currentVideo.author}</p>
                        </div>
                    </div>
                    
                    <AnalysisReport 
                        analysis={analysisResult} 
                        video={currentVideo}
                        onClose={() => {
                            setAnalysisResult(null);
                            setCurrentVideo(null);
                        }} 
                    />
                </div>
            )}

            {/* 2. Channel Analysis Report */}
            {mode === 'channel' && channelAnalysis && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    <ChannelAnalysisReport 
                        analysis={channelAnalysis}
                        userProfile={channelProfile}
                        onClose={() => setChannelAnalysis(null)}
                    />
                </div>
            )}

            {/* 3. Batch Results & Summary */}
            {(mode === 'batch' || (batchResults.length > 0 && mode !== 'single' && mode !== 'channel')) && batchResults.length > 0 && (
                <div className="animate-in fade-in slide-in-from-bottom-4">
                    <h3 className="text-xl font-bold text-gray-900 px-2 mb-6">Kết quả phân tích ({batchResults.length})</h3>
                    
                    {/* BATCH SUMMARY REPORT SECTION */}
                    <div id="batch-summary-section">
                        {batchSummary ? (
                            <BatchSummaryReport 
                                analysis={batchSummary} 
                                onClose={() => setBatchSummary(null)}
                            />
                        ) : (
                            /* Only show button if not processing summary and we have valid results */
                            batchResults.filter(i => i.status === 'success').length >= 2 && !isProcessing && (
                                <div className="mb-10 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
                                    <div className="flex items-center gap-4">
                                        <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center text-blue-600 shadow-sm text-xl">
                                            <i className="fa-solid fa-lightbulb"></i>
                                        </div>
                                        <div>
                                            <h4 className="text-lg font-bold text-gray-900">Tổng Hợp Insight & Chiến Lược</h4>
                                            <p className="text-gray-600 text-sm">Dùng AI để tìm ra công thức chung và định hướng từ nhóm video này.</p>
                                        </div>
                                    </div>
                                    <button 
                                        onClick={handleGenerateBatchSummary}
                                        className="whitespace-nowrap px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all active:scale-95 flex items-center gap-2"
                                    >
                                        <i className="fa-solid fa-wand-magic-sparkles"></i> Đánh Giá Chi Tiết & Định Hướng
                                    </button>
                                </div>
                            )
                        )}
                    </div>

                    {/* Individual Batch Cards */}
                    <div className="grid md:grid-cols-2 gap-6">
                        {batchResults.map((item, idx) => (
                            <div key={idx} className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm flex gap-5 hover:shadow-md transition-shadow">
                                <img src={item.video.thumbnail} className="w-20 h-24 bg-gray-200 rounded-xl object-cover flex-shrink-0" alt="thumb" />
                                <div className="flex-1 min-w-0 flex flex-col justify-between">
                                    <div>
                                        <h4 className="text-base font-bold text-gray-900 line-clamp-1">{item.video.title}</h4>
                                        <p className="text-sm text-gray-600 mb-3">{item.video.author}</p>
                                        {item.analysis && (
                                            <div className="flex flex-wrap gap-2">
                                                <span className={`text-sm px-2.5 py-1 rounded-md font-bold ${item.analysis.hookScore >= 7 ? 'bg-emerald-100 text-emerald-900' : 'bg-yellow-100 text-yellow-900'}`}>
                                                    Hook: {item.analysis.hookScore}
                                                </span>
                                                <span className={`text-sm px-2.5 py-1 rounded-md font-bold ${item.analysis.viralScore >= 7 ? 'bg-teal-100 text-teal-900' : 'bg-blue-100 text-blue-900'}`}>
                                                    Viral: {item.analysis.viralScore}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                    
                                    {item.analysis && (
                                        <div className="flex items-center gap-2 mt-4 justify-between">
                                            <button 
                                                onClick={() => {
                                                    setMode('single');
                                                    setCurrentVideo(item.video);
                                                    setAnalysisResult(item.analysis);
                                                    window.scrollTo({top: 0, behavior: 'smooth'});
                                                }}
                                                className="text-sm text-emerald-800 font-bold hover:underline flex items-center gap-1"
                                            >
                                                Xem chi tiết <i className="fa-solid fa-arrow-right"></i>
                                            </button>

                                            <button
                                                onClick={() => item.analysis && handleSaveBatchItem({video: item.video, analysis: item.analysis})}
                                                disabled={savingBatchIds.has(item.video.id) || savedBatchIds.has(item.video.id)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all flex items-center gap-2 ${
                                                    savedBatchIds.has(item.video.id)
                                                    ? 'bg-gray-100 text-gray-500 border-gray-200' 
                                                    : 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100 hover:text-green-800 hover:border-green-300'
                                                }`}
                                            >
                                                {savingBatchIds.has(item.video.id) ? (
                                                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                                                ) : savedBatchIds.has(item.video.id) ? (
                                                    <i className="fa-solid fa-check"></i>
                                                ) : (
                                                    <i className="fa-solid fa-file-excel"></i>
                                                )}
                                                {savingBatchIds.has(item.video.id) ? 'Đang lưu' : savedBatchIds.has(item.video.id) ? 'Đã lưu' : 'Lưu Sheet'}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* History List */}
            <div className="pt-10 border-t border-gray-200">
                <HistoryList 
                    items={history} 
                    onClear={handleClearHistory}
                    onSelect={handleSelectHistory}
                />
            </div>
        </div>
        </>
      );
    }
  };

  return (
    <div className="min-h-screen pb-20 flex flex-col items-center bg-slate-50 text-gray-900 font-sans">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
      
      {/* Settings Modal */}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}

      {/* Header */}
      <header className="w-full bg-white/80 backdrop-blur-md sticky top-0 z-50 border-b border-gray-200 transition-all">
        <div className="max-w-[90%] xl:max-w-[80%] mx-auto px-6 h-20 flex items-center justify-between">
          <button onClick={() => setCurrentView('home')} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
            <div className="w-10 h-10 bg-gradient-to-tr from-emerald-700 to-teal-700 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <i className="fa-solid fa-chart-pie text-white text-lg"></i>
            </div>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight text-gray-900">TikTok <span className="text-emerald-800">Analyst</span></h1>
          </button>
          <nav className="flex items-center gap-2 md:gap-4">
            <button 
                onClick={() => setShowSettings(true)}
                className="w-10 h-10 flex items-center justify-center text-gray-500 hover:text-emerald-800 hover:bg-emerald-50 rounded-xl transition-all"
                title="Cài đặt kết nối Sheet"
            >
                <i className="fa-solid fa-gear text-lg"></i>
            </button>
            <button 
              onClick={() => setCurrentView('home')}
              className={`text-base font-semibold px-4 py-2 rounded-xl transition-colors ${currentView === 'home' ? 'text-emerald-800 bg-emerald-50' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'}`}
            >
              Phân Tích
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-[90%] xl:max-w-[80%] px-4 mt-16 flex-1">
        {renderContent()}
      </main>

      {/* Footer */}
      <footer className="mt-24 py-10 border-t border-gray-200 w-full bg-white">
        <div className="max-w-[90%] xl:max-w-[80%] mx-auto px-6 text-gray-600 text-sm">
          <div className="flex flex-col md:flex-row justify-between items-center gap-6 mb-8">
            <p className="text-base">&copy; 2025 TikTok AI Analyst. All rights reserved.</p>
            <div className="flex gap-8">
              <button onClick={() => setCurrentView('privacy')} className="hover:text-emerald-800 transition-colors text-base font-medium">Chính Sách Bảo Mật</button>
              <button onClick={() => setCurrentView('terms')} className="hover:text-emerald-800 transition-colors text-base font-medium">Điều Khoản Dịch Vụ</button>
            </div>
          </div>
          
          <div className="border-t border-gray-100 pt-8 flex flex-col md:flex-row items-center md:items-start justify-between gap-6">
            <div className="flex flex-col gap-2 items-center md:items-start">
                <p className="font-bold text-gray-800 text-base">Develope by Chu Mjn</p>
                <p className="text-base">Nâng tầm nhà sáng tạo với công nghệ AI.</p>
            </div>
            <div className="flex gap-4">
              <a href="#" className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center hover:bg-emerald-800 hover:text-white transition-colors">
                <i className="fa-solid fa-globe text-lg"></i>
              </a>
              <a href="#" className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center hover:bg-emerald-800 hover:text-white transition-colors">
                <i className="fa-solid fa-envelope text-lg"></i>
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
