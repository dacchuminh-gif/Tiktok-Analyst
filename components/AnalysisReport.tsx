
import React, { useState } from 'react';
import { ContentAnalysis, TikTokVideo } from '../types';
import { saveToGoogleSheet } from '../services/googleSheetService';

interface AnalysisReportProps {
  analysis: ContentAnalysis;
  video?: TikTokVideo;
  onClose: () => void;
}

export const AnalysisReport: React.FC<AnalysisReportProps> = ({ analysis, video, onClose }) => {
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const handleSave = async () => {
    if (!video) return;
    setIsSaving(true);
    const success = await saveToGoogleSheet({ analysis, video }, 'video');
    setIsSaving(false);
    if (success) {
        setIsSaved(true);
    } else {
        alert("Lưu thất bại. Vui lòng thử lại.");
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-6 lg:p-8 animate-in slide-in-from-bottom-6 duration-500 mt-8 shadow-xl relative overflow-hidden">
      {/* Background decoration */}
      <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-100 rounded-full blur-3xl -z-10 pointer-events-none opacity-40"></div>
      
      {/* Header Section */}
      <div className="flex flex-col md:flex-row justify-between items-start mb-8 gap-4">
        <div>
           <h3 className="text-2xl font-bold text-gray-900 flex items-center gap-3">
             <i className="fa-solid fa-microscope text-emerald-800"></i>
             AI Phân Tích Chuyên Sâu
           </h3>
           <div className="flex flex-wrap gap-2 mt-2">
              <span className="bg-emerald-100 text-emerald-800 text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wide border border-emerald-200">
                {analysis.niche}
              </span>
              <span className="bg-gray-100 text-gray-600 text-xs font-bold px-3 py-1 rounded-full border border-gray-200">
                <i className="fa-regular fa-clock mr-1"></i>{video?.duration}s
              </span>
           </div>
        </div>
        
        <div className="flex gap-3 w-full md:w-auto">
            {video && (
                <button 
                    onClick={handleSave}
                    disabled={isSaving || isSaved}
                    className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl transition-all font-bold text-sm border ${
                        isSaved 
                        ? 'bg-gray-100 text-gray-500 border-gray-200 cursor-not-allowed' 
                        : 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100 hover:text-green-800 hover:border-green-300 shadow-sm'
                    }`}
                >
                    {isSaving ? <i className="fa-solid fa-circle-notch fa-spin"></i> : isSaved ? <i className="fa-solid fa-check-circle"></i> : <i className="fa-solid fa-file-excel"></i>}
                    {isSaving ? 'Đang lưu...' : isSaved ? 'Đã Lưu' : 'Lưu Sheet'}
                </button>
            )}
            <button onClick={onClose} className="w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-900 transition-colors">
              <i className="fa-solid fa-xmark text-xl"></i>
            </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-8 mb-8">
        {/* LEFT: Scores & Summary (4 Cols) */}
        <div className="lg:col-span-5 space-y-6">
           
           {/* Scores Matrix */}
           <div className="grid grid-cols-2 gap-4">
              <div className="bg-gray-50 p-4 rounded-2xl border border-gray-200 text-center">
                 <span className="text-gray-500 text-xs font-bold uppercase tracking-wider block mb-1">Hook Score</span>
                 <span className={`text-4xl font-black ${analysis.hookScore >= 8 ? 'text-emerald-600' : analysis.hookScore >= 6 ? 'text-yellow-600' : 'text-red-600'}`}>
                   {analysis.hookScore}<span className="text-lg text-gray-400 font-medium">/10</span>
                 </span>
              </div>
              <div className="bg-gray-50 p-4 rounded-2xl border border-gray-200 text-center">
                 <span className="text-gray-500 text-xs font-bold uppercase tracking-wider block mb-1">Viral Score</span>
                 <span className={`text-4xl font-black ${analysis.viralScore >= 8 ? 'text-blue-600' : analysis.viralScore >= 6 ? 'text-yellow-600' : 'text-gray-600'}`}>
                   {analysis.viralScore}<span className="text-lg text-gray-400 font-medium">/10</span>
                 </span>
              </div>
           </div>

           {/* Summary */}
           <div className="bg-blue-50/50 p-5 rounded-2xl border border-blue-100">
               <h4 className="text-sm font-bold text-blue-900 mb-2 uppercase tracking-wide">Tóm tắt khách quan</h4>
               <p className="text-sm text-gray-800 leading-relaxed font-medium">{analysis.summary}</p>
           </div>

           {/* Watch on TikTok Button (Deep Link) */}
           {/* IMPORTANT: This is the safest way to ensure video is watchable on all devices including mobile.
               Embedding hotlinks often results in 403 Forbidden due to Referrer policies. */}
           {video && (
               <a 
                 href={video.downloadUrl || `https://www.tiktok.com/${video.author}/video/${video.id}`} 
                 target="_blank" 
                 rel="noopener noreferrer"
                 className="flex items-center justify-center gap-3 w-full py-4 bg-gray-900 hover:bg-black text-white rounded-2xl font-bold transition-all shadow-lg shadow-gray-300 hover:shadow-gray-400"
               >
                  <i className="fa-brands fa-tiktok text-xl"></i>
                  Xem Video Gốc trên TikTok
               </a>
           )}
        </div>

        {/* RIGHT: Analysis Details (8 Cols) */}
        <div className="lg:col-span-7 space-y-6">
           
           {/* Hook Analysis */}
           <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
             <h4 className="text-lg font-bold text-gray-900 mb-3 flex items-center gap-2">
               <i className="fa-solid fa-anchor text-emerald-800"></i> Phân Tích Hook (3s Đầu)
             </h4>
             <p className="text-base text-gray-800 leading-relaxed italic border-l-4 border-emerald-500 pl-4 bg-gray-50 py-2 pr-2 rounded-r-lg">
               "{analysis.hookAnalysis}"
             </p>
           </div>

           {/* Style & Structure Grid */}
           <div className="grid md:grid-cols-2 gap-6">
              <div className="bg-gray-50 p-5 rounded-2xl border border-gray-200">
                 <h4 className="text-base font-bold text-gray-900 mb-3 uppercase tracking-wide text-xs text-gray-500">Định Dạng (Identity)</h4>
                 <div className="space-y-3">
                    <div className="flex justify-between items-center border-b border-gray-200 pb-2">
                       <span className="text-sm text-gray-600 font-medium">Phong Cách</span>
                       <span className="text-sm font-bold text-gray-900 text-right">{analysis.style}</span>
                    </div>
                    <div className="flex justify-between items-center">
                       <span className="text-sm text-gray-600 font-medium">Giọng Điệu</span>
                       <span className="text-sm font-bold text-gray-900 text-right">{analysis.voice}</span>
                    </div>
                 </div>
              </div>

              <div className="bg-gray-50 p-5 rounded-2xl border border-gray-200">
                 <h4 className="text-base font-bold text-gray-900 mb-3 uppercase tracking-wide text-xs text-gray-500">Cấu Trúc Tuyến Tính</h4>
                 <div className="flex flex-col gap-2">
                    {analysis.structure.map((step, idx) => (
                       <div key={idx} className="flex items-start gap-2">
                          <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold flex-shrink-0 mt-0.5">{idx+1}</span>
                          <span className="text-sm font-bold text-gray-800">{step}</span>
                       </div>
                    ))}
                 </div>
              </div>
           </div>
        </div>
      </div>

       {/* Visual Hooks & Strategic Advice Grid (MOVED TO FULL WIDTH ROW) */}
       <div className="grid md:grid-cols-2 gap-6 mb-8">
            {/* Visual Hooks */}
           <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm h-full">
              <h4 className="text-base font-bold text-gray-900 mb-4 flex items-center gap-2">
                 <i className="fa-solid fa-eye text-indigo-700"></i> Yếu Tố Thị Giác (Visual Hooks)
              </h4>
              <div className="flex flex-wrap gap-2">
                 {analysis.visualHooks.map((hook, idx) => (
                   <span key={idx} className="bg-indigo-50 text-indigo-900 border border-indigo-100 px-3 py-1.5 rounded-lg text-sm font-semibold">
                      {hook}
                   </span>
                 ))}
              </div>
           </div>

           {/* Strategic Advice */}
           <div className="bg-gradient-to-r from-emerald-50 to-teal-50 p-6 rounded-2xl border border-emerald-100 h-full">
              <h4 className="text-base font-bold text-emerald-900 mb-4 flex items-center gap-2">
                 <i className="fa-solid fa-lightbulb text-emerald-600"></i> Lời Khuyên Chiến Lược
              </h4>
              <ul className="space-y-3">
                 {analysis.improvementTips.map((tip, idx) => (
                    <li key={idx} className="flex gap-3 text-sm text-emerald-900 font-medium">
                       <i className="fa-solid fa-check text-emerald-600 mt-1 flex-shrink-0"></i>
                       <span className="leading-relaxed">{tip}</span>
                    </li>
                 ))}
              </ul>
           </div>
       </div>

      {/* FULL SCRIPT AUDIT SECTION (Full Width) */}
      <div className="mt-10 border-t border-gray-200 pt-8">
          <div className="bg-gray-900 rounded-t-xl px-6 py-4 flex items-center justify-between">
             <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center">
                   <i className="fa-solid fa-file-lines text-sm"></i>
                </div>
                <div>
                    <h4 className="text-lg font-bold text-white">Audit Kịch Bản & Nội Dung (Verbatim)</h4>
                    <p className="text-xs text-gray-400">Ghi chép chính xác từng chữ và mô tả hình ảnh.</p>
                </div>
             </div>
          </div>
          
          <div className="border border-gray-200 border-t-0 rounded-b-xl overflow-hidden bg-white shadow-sm">
             <div className="overflow-x-auto">
                 {analysis.scriptTable ? (
                     <table className="w-full text-left border-collapse min-w-[600px]">
                         <thead>
                             <tr className="bg-gray-50 border-b border-gray-200">
                                 <th className="px-6 py-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-[12%] whitespace-nowrap">Thời gian</th>
                                 <th className="px-6 py-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-[44%] border-l border-gray-200">
                                    <i className="fa-solid fa-video mr-1.5"></i>Hình ảnh (Visual)
                                 </th>
                                 <th className="px-6 py-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-[44%] border-l border-gray-200">
                                    <i className="fa-solid fa-microphone-lines mr-1.5"></i>Âm thanh (Audio)
                                 </th>
                             </tr>
                         </thead>
                         <tbody className="divide-y divide-gray-100">
                             {analysis.scriptTable.map((item, index) => (
                                 <tr key={index} className="hover:bg-blue-50/30 transition-colors group">
                                     <td className="px-6 py-4 text-sm font-bold text-gray-500 align-top bg-gray-50/50 group-hover:bg-blue-50/50 whitespace-nowrap">
                                         {item.scene.replace('Cảnh ', '')}
                                     </td>
                                     <td className="px-6 py-4 text-sm text-gray-800 align-top leading-relaxed border-l border-gray-100">
                                         {item.visual}
                                     </td>
                                     <td className="px-6 py-4 text-sm text-gray-800 align-top leading-relaxed font-mono bg-gray-50/30 border-l border-gray-100 whitespace-pre-wrap">
                                         {item.audio}
                                     </td>
                                 </tr>
                             ))}
                         </tbody>
                     </table>
                 ) : (
                    <div className="p-8 text-center text-gray-500">
                        Chưa có dữ liệu kịch bản chi tiết.
                    </div>
                 )}
             </div>
          </div>
      </div>
    </div>
  );
};
