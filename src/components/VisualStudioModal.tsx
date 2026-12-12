import React, { useRef, useState } from 'react';
import {
  X,
  Image as ImageIcon,
  Film,
  Wand2,
  Upload,
  Download,
  Loader2,
  AlertCircle,
  MessageSquarePlus,
} from 'lucide-react';
import { generateOrEditImage, generateEducationalVideo } from '../services/api.ts';

interface VisualStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSendToChat?: (payload: { url: string; kind: 'image' | 'video'; prompt: string }) => void;
}

type StudioTab = 'image' | 'high-res' | 'video';

export const VisualStudioModal: React.FC<VisualStudioModalProps> = ({
  isOpen,
  onClose,
  onSendToChat,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('image');
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '4:3' | '1:1' | '3:4' | '9:16'>('16:9');
  const [videoAspectRatio, setVideoAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [imageSize, setImageSize] = useState<'1K' | '2K' | '4K'>('1K');

  const [sourcePreview, setSourcePreview] = useState<{
    dataUrl: string;
    mimeType: string;
    name: string;
  } | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    url: string;
    kind: 'image' | 'video';
    caption?: string;
    modelUsed: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please upload an image file (PNG, JPEG, or WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourcePreview({
          dataUrl: reader.result,
          mimeType: file.type,
          name: file.name,
        });
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;

    setIsGenerating(true);
    setError(null);
    setResult(null);

    try {
      if (activeTab === 'video') {
        const res = await generateEducationalVideo({
          prompt: prompt.trim(),
          imageBase64: sourcePreview?.dataUrl,
          imageMimeType: sourcePreview?.mimeType,
          aspectRatio: videoAspectRatio,
          duration: '6s',
        });
        setResult({
          url: res.videoUrl,
          kind: 'video',
          modelUsed: res.modelUsed,
        });
      } else {
        const mode =
          activeTab === 'high-res'
            ? 'high-res'
            : sourcePreview
              ? 'edit'
              : 'create';
        const res = await generateOrEditImage({
          prompt: prompt.trim(),
          sourceImageBase64: sourcePreview?.dataUrl,
          sourceMimeType: sourcePreview?.mimeType,
          mode,
          imageSize: activeTab === 'high-res' ? imageSize : undefined,
          aspectRatio,
        });
        setResult({
          url: res.imageUrl,
          kind: 'image',
          caption: res.caption,
          modelUsed: res.modelUsed,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const link = document.createElement('a');
    link.href = result.url;
    link.download = `spark-visual-${Date.now()}.${result.kind === 'video' ? 'mp4' : 'png'}`;
    link.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Visual Study Studio"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-[#0E1422] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-100">
              Visual Study Studio
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Create diagrams, edit uploaded notes, or animate concepts into short study videos
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
            aria-label="Close Visual Study Studio"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-4">
          <div className="inline-flex p-1 rounded-xl bg-[#090D16] border border-slate-800 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('image')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'image'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Create & Edit Image</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('high-res')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'high-res'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>High-Res Diagram (1K–4K)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('video')}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'video'
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Animate / Video</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-5">
          <form onSubmit={handleGenerate} className="space-y-4">
            {/* Optional Reference Photo */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-800/80 bg-[#0A0F1A]">
              <div className="flex items-center gap-3 min-w-0">
                {sourcePreview ? (
                  <img
                    src={sourcePreview.dataUrl}
                    alt="Uploaded reference"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg object-cover border border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0">
                    <Upload className="w-4 h-4 text-slate-500" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-200 truncate">
                    {sourcePreview
                      ? sourcePreview.name
                      : activeTab === 'video'
                        ? 'Optional starting photo to animate'
                        : 'Optional reference photo to edit'}
                  </div>
                  <div className="text-xs text-slate-400">
                    {sourcePreview
                      ? 'Attached as visual reference'
                      : 'Upload a textbook sketch, diagram, or photo'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {sourcePreview ? 'Replace Photo' : 'Upload Photo'}
                </button>
                {sourcePreview && (
                  <button
                    type="button"
                    onClick={() => setSourcePreview(null)}
                    className="px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Prompt */}
            <div>
              <label
                htmlFor="studio-prompt"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                {activeTab === 'video'
                  ? 'Describe the animation or concept motion'
                  : sourcePreview
                    ? 'How should SPARK modify or annotate this image?'
                    : 'Describe the educational diagram or illustration'}
              </label>
              <textarea
                id="studio-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                placeholder={
                  activeTab === 'video'
                    ? 'e.g., Smooth physics demonstration showing planetary orbits around a star with clear elliptical paths...'
                    : sourcePreview
                      ? 'e.g., Add clean step-by-step vector force labels and highlight the normal force...'
                      : 'e.g., Clean cross-section illustration of a eukaryotic cell on dark slate background with crisp organelles...'
                }
                className="w-full rounded-xl border border-slate-800 bg-[#0A0F1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/70"
              />
            </div>

            {/* Options Row */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                {activeTab === 'video' ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Aspect Ratio</span>
                    <div className="inline-flex p-0.5 rounded-lg bg-[#090D16] border border-slate-800">
                      {(['16:9', '9:16'] as const).map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setVideoAspectRatio(ratio)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                            videoAspectRatio === ratio
                              ? 'bg-slate-800 text-slate-100'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {ratio === '16:9' ? '16:9 Landscape' : '9:16 Portrait'}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">Aspect</span>
                      <select
                        value={aspectRatio}
                        onChange={(e) =>
                          setAspectRatio(
                            e.target.value as '16:9' | '4:3' | '1:1' | '3:4' | '9:16'
                          )
                        }
                        className="rounded-lg border border-slate-800 bg-[#0A0F1A] px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                      >
                        <option value="16:9">16:9</option>
                        <option value="4:3">4:3</option>
                        <option value="1:1">1:1</option>
                        <option value="3:4">3:4</option>
                        <option value="9:16">9:16</option>
                      </select>
                    </div>

                    {activeTab === 'high-res' && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-400">Resolution</span>
                        <div className="inline-flex p-0.5 rounded-lg bg-[#090D16] border border-slate-800">
                          {(['1K', '2K', '4K'] as const).map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => setImageSize(sz)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                                imageSize === sz
                                  ? 'bg-slate-800 text-slate-100'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={!prompt.trim() || isGenerating}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {activeTab === 'video' ? 'Generating Video (may take ~1–2 min)...' : 'Generating...'}
                    </span>
                  </>
                ) : (
                  <span>{activeTab === 'video' ? 'Generate Video' : 'Generate Visual'}</span>
                )}
              </button>
            </div>
          </form>

          {error && (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-950/50 border border-rose-800/60 text-rose-200 text-sm">
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" />
              <div>{error}</div>
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-slate-800 bg-[#0A0F1A] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Generated with {result.modelUsed}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </button>
                  {onSendToChat && (
                    <button
                      type="button"
                      onClick={() => {
                        onSendToChat({
                          url: result.url,
                          kind: result.kind,
                          prompt: prompt.trim(),
                        });
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      <span>Use in Chat</span>
                    </button>
                  )}
                </div>
              </div>

              {result.kind === 'video' ? (
                <video
                  src={result.url}
                  controls
                  autoPlay
                  loop
                  className="w-full max-h-[360px] rounded-lg bg-black"
                />
              ) : (
                <img
                  src={result.url}
                  alt={prompt}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[380px] object-contain rounded-lg bg-black/40"
                />
              )}

              {result.caption && (
                <p className="text-xs text-slate-300 leading-relaxed">{result.caption}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
