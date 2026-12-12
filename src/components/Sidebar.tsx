import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Plus,
  Search,
  MessageSquare,
  Compass,
  Wand2,
  Mic,
  Settings,
  Pencil,
  Trash2,
  Check,
  X,
  LogIn,
  LogOut,
  PanelLeftClose,
} from 'lucide-react';
import type { Conversation } from '../types.ts';

interface SidebarProps {
  isOpen: boolean;
  onCloseMobile: () => void;
  activeView: 'chat' | 'lessons';
  onSelectView: (view: 'chat' | 'lessons') => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, newTitle: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onOpenVisualStudio: () => void;
  onOpenLiveVoice: () => void;
  onOpenSettings: () => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onCloseMobile,
  activeView,
  onSelectView,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onDeleteConversation,
  onOpenVisualStudio,
  onOpenLiveVoice,
  onOpenSettings,
  user,
  authLoading,
  onSignIn,
  onSignOut,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = conversations.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return c.title.toLowerCase().includes(q) || c.subject.toLowerCase().includes(q);
  });

  const startEditing = (c: Conversation) => {
    setEditingId(c.id);
    setEditTitle(c.title);
    setConfirmDeleteId(null);
  };

  const commitRename = async (id: string) => {
    if (editTitle.trim()) {
      await onRenameConversation(id, editTitle.trim());
    }
    setEditingId(null);
  };

  const sidebarContent = (
    <aside className="w-72 h-full flex flex-col bg-[#0B101B] border-r border-slate-800/80 select-none">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-slate-800/70 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectView('chat');
            onNewChat();
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <svg
            viewBox="0 0 28 28"
            className="w-6 h-6 text-sky-400 shrink-0"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M14 2.5L16.9 10.1L24.5 13L16.9 15.9L14 23.5L11.1 15.9L3.5 13L11.1 10.1L14 2.5Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-display text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            SPARK 2.0
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 cursor-pointer"
          aria-label="Close sidebar"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Actions */}
      <div className="p-3 space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectView('chat');
            onNewChat();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>New Chat</span>
        </button>

        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => {
              onSelectView('lessons');
              onCloseMobile();
            }}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeView === 'lessons'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-300 hover:bg-slate-800/60 hover:text-slate-100'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Lesson Paths</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenVisualStudio();
              onCloseMobile();
            }}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800/60 hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span>Visual Studio</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onOpenLiveVoice();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-200 bg-[#121A2B] hover:bg-[#172238] border border-slate-800/90 transition-colors cursor-pointer"
        >
          <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Start Live Voice Session</span>
        </button>
      </div>

      {/* Search History */}
      <div className="px-3 pb-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            aria-label="Search conversations"
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#090D16] border border-slate-800/90 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
          />
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-1">
        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-500">
            {conversations.length === 0
              ? 'Your study sessions will appear here.'
              : 'No matching conversations.'}
          </div>
        ) : (
          filtered.map((conv) => {
            const isSelected = activeView === 'chat' && activeConversationId === conv.id;
            const isEditing = editingId === conv.id;
            const isConfirmingDelete = confirmDeleteId === conv.id;

            return (
              <div
                key={conv.id}
                className={`group rounded-xl px-2.5 py-2 transition-colors ${
                  isSelected
                    ? 'bg-slate-800/80 text-slate-100'
                    : 'text-slate-300 hover:bg-slate-900/80'
                }`}
              >
                {isEditing ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitRename(conv.id);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 rounded-md bg-[#090D16] border border-sky-500/60 px-2 py-1 text-xs text-slate-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void commitRename(conv.id)}
                      className="p-1 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      aria-label="Save title"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                      aria-label="Cancel rename"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : isConfirmingDelete ? (
                  <div className="flex items-center justify-between gap-2 py-0.5">
                    <span className="text-xs text-rose-300 truncate">Delete session?</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteConversation(conv.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-medium cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectView('chat');
                        onSelectConversation(conv.id);
                        onCloseMobile();
                      }}
                      className="flex-1 min-w-0 text-left flex items-start gap-2.5 cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium truncate text-slate-100">
                          {conv.title}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5 tabular-nums">
                          {conv.subject} · {formatShortDate(conv.updatedAt)}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditing(conv)}
                        className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-700/60 cursor-pointer"
                        aria-label={`Rename ${conv.title}`}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(conv.id);
                          setEditingId(null);
                        }}
                        className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-700/60 cursor-pointer"
                        aria-label={`Delete ${conv.title}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Account & Settings Footer */}
      <div className="p-3 border-t border-slate-800/80 space-y-2 shrink-0 bg-[#0A0F1A]">
        {authLoading ? (
          <div className="text-xs text-slate-400 px-2 py-1.5">Checking session...</div>
        ) : user ? (
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-100 truncate">
                {user.displayName || 'SPARK Learner'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                Cloud synced · {user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#131C2E] hover:bg-[#19253C] border border-slate-700/70 text-xs font-medium text-slate-100 transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-sky-400" />
              <span>Sign in with Google</span>
            </button>
            <div className="text-[11px] text-slate-500 text-center">
              Saved locally until signed in
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5 text-slate-400" />
          <span>Learning Preferences</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className={`hidden lg:block h-full shrink-0 ${isOpen ? 'w-72' : 'w-0 overflow-hidden'}`}>
        {isOpen && sidebarContent}
      </div>

      {/* Mobile slide-over */}
      {isOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
