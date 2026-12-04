import { useState } from 'react';
import {
  AtSign,
  Bold,
  Check,
  CheckSquare,
  Clock3,
  Code,
  Hash,
  Italic,
  Link2,
  List,
  MoreVertical,
  Paperclip,
  Plus,
  Search,
  Send,
  Smile,
  Sparkles,
  Star,
  Users,
} from 'lucide-react';
import type { Conversation } from '../types';

export function SlackInterface({
  conversations,
  selectedId,
  onSelectConversation,
  onSendMessage,
  onToggleTask,
  onSimulateScenario,
}: {
  conversations: Conversation[];
  selectedId: string;
  onSelectConversation: (id: string) => void;
  onSendMessage: (conversationId: string, text: string, sender?: string) => void;
  onToggleTask: (conversationId: string, taskId: string) => void;
  onSimulateScenario: (scenarioType: 'urgent' | 'deadline' | 'task' | 'casual') => void;
}) {
  const [inputText, setInputText] = useState('');
  const [showRecap, setShowRecap] = useState(true);

  const slackConversations = conversations.filter((c) => c.source === 'slack');
  const activeChat =
    slackConversations.find((c) => c.id === selectedId) || slackConversations[0] || null;

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputText.trim() || !activeChat) return;
    onSendMessage(activeChat.id, inputText.trim(), 'Dhruv (You)');
    setInputText('');
  };

  return (
    <div className="slack-app-container flex h-[calc(100vh-68px)] w-full overflow-hidden bg-[#1a1d21] font-sans text-[#d1d2d3]">
      {/* LEFT WORKSPACE & CHANNELS SIDEBAR */}
      <aside className="slack-sidebar flex w-[280px] flex-col border-r border-[#35373b] bg-[#19171d] text-[#c9c7c7]">
        {/* Workspace Brand Header */}
        <div className="flex h-[52px] items-center justify-between border-b border-[#35373b] px-4 py-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#4a154b] text-sm font-bold text-white shadow">
              A
            </div>
            <div>
              <h3 className="truncate text-sm font-bold text-white">Acme Engineering</h3>
              <p className="flex items-center gap-1 text-[11px] text-[#2bac76]">
                <span className="h-2 w-2 rounded-full bg-[#2bac76]"></span> dhruv@acme.dev
              </p>
            </div>
          </div>
        </div>

        {/* Channels List */}
        <div className="flex-1 space-y-4 overflow-y-auto px-2 py-3 text-sm">
          <div>
            <div className="flex items-center justify-between px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-[#9b9999]">
              <span>Channels</span>
              <button
                onClick={() => onSimulateScenario('task')}
                className="text-xs text-[#9b9999] hover:text-white"
                title="Simulate Slack message"
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="mt-1 space-y-0.5">
              {slackConversations.map((c) => {
                const isSelected = activeChat?.id === c.id;
                return (
                  <button
                    key={c.id}
                    onClick={() => onSelectConversation(c.id)}
                    className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition ${
                      isSelected
                        ? 'bg-[#1164a3] font-semibold text-white'
                        : 'text-[#c9c7c7] hover:bg-[#27242c] hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <Hash size={14} className={isSelected ? 'text-white' : 'text-[#9b9999]'} />
                      <span className="truncate">{c.conversationName.replace('#', '')}</span>
                    </div>
                    {c.unreadCount > 0 && (
                      <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                        {c.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-[#9b9999]">
              Direct Messages
            </div>
            <div className="mt-1 space-y-0.5 text-xs text-[#c9c7c7]">
              <div className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-[#27242c]">
                <span className="h-2 w-2 rounded-full bg-[#2bac76]"></span>
                <span>Maya Chen</span>
              </div>
              <div className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-[#27242c]">
                <span className="h-2 w-2 rounded-full bg-[#2bac76]"></span>
                <span>Alex Rivera</span>
              </div>
              <div className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-[#27242c]">
                <span className="h-2 w-2 rounded-full bg-slate-500"></span>
                <span>Slackbot [AI Companion]</span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* MAIN CHANNEL VIEW */}
      {activeChat ? (
        <section className="slack-main flex flex-1 flex-col bg-[#1a1d21]">
          {/* Channel Header */}
          <header className="flex h-[52px] items-center justify-between border-b border-[#35373b] bg-[#1a1d21] px-5">
            <div className="flex items-center gap-2.5">
              <Hash size={18} className="text-[#9b9999]" />
              <h2 className="text-sm font-bold text-white">
                {activeChat.conversationName.replace('#', '')}
              </h2>
              <Star size={14} className="cursor-pointer text-[#9b9999] hover:text-amber-400" />
              <div className="mx-2 h-4 w-px bg-[#35373b]"></div>
              <p className="hidden text-xs text-[#9b9999] md:block">{activeChat.topic ?? 'General discussion'}</p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowRecap(!showRecap)}
                className="flex items-center gap-1.5 rounded-md border border-[#4a154b] bg-[#4a154b]/30 px-3 py-1 text-xs font-semibold text-[#f2c744] hover:bg-[#4a154b]/50"
              >
                <Sparkles size={13} className="text-[#f2c744]" />
                <span>/catchup Recap</span>
              </button>
              <div className="flex items-center gap-1 text-xs text-[#9b9999]">
                <Users size={14} />
                <span>42</span>
              </div>
            </div>
          </header>

          {/* SLACKBOT IN-CHANNEL CATCH-UP DIGEST */}
          {showRecap && (
            <div className="m-4 rounded-lg border border-[#e8912d]/40 bg-[#222529] p-4 text-xs shadow-md">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded bg-[#e8912d] text-xs font-bold text-white">
                    🤖
                  </div>
                  <div>
                    <span className="font-bold text-white">Slackbot</span>
                    <span className="ml-1.5 rounded bg-slate-700 px-1 py-0.2 text-[10px] font-semibold text-slate-300">
                      APP
                    </span>
                    <span className="ml-2 text-[#9b9999]">Today at {activeChat.summaryGeneratedAt}</span>
                  </div>
                </div>
                <button
                  onClick={() => setShowRecap(false)}
                  className="text-xs text-[#9b9999] hover:text-white"
                >
                  Dismiss
                </button>
              </div>

              <div className="mt-2.5 space-y-2 border-l-2 border-[#e8912d] pl-3">
                <p className="font-semibold text-white">
                  ⚡ Channel Digest: {activeChat.summary}
                </p>

                {activeChat.actionItems.length > 0 && (
                  <div>
                    <p className="font-bold text-[#c9c7c7]">Action Items assigned to you:</p>
                    <div className="mt-1 space-y-1">
                      {activeChat.actionItems.map((task) => (
                        <label
                          key={task.id}
                          className="flex cursor-pointer items-center gap-2 text-slate-200"
                        >
                          <input
                            type="checkbox"
                            checked={task.done}
                            onChange={() => onToggleTask(activeChat.id, task.id)}
                            className="h-3.5 w-3.5 accent-[#2bac76]"
                          />
                          <span className={task.done ? 'line-through text-slate-500' : ''}>
                            {task.title} (due {task.due})
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {activeChat.deadlines.length > 0 && (
                  <div className="flex items-center gap-2 text-[#f2c744]">
                    <Clock3 size={13} />
                    <span>Upcoming: {activeChat.deadlines[0].title} ({activeChat.deadlines[0].when})</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Messages Stream */}
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-3">
            {activeChat.messages.map((m) => (
              <div key={m.id} className="group flex items-start gap-3 rounded p-1 hover:bg-[#222529]/60">
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#4a154b] text-xs font-bold text-white shadow">
                  {m.sender.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-bold text-white">{m.sender}</span>
                    <span className="text-[11px] text-[#9b9999]">{m.timestamp}</span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#d1d2d3]">{m.text}</p>

                  {/* Reaction pills */}
                  <div className="mt-2 flex items-center gap-1.5">
                    <button className="flex items-center gap-1 rounded-full border border-[#35373b] bg-[#222529] px-2 py-0.5 text-[11px] text-[#c9c7c7] hover:border-slate-500">
                      👍 <span>3</span>
                    </button>
                    <button className="flex items-center gap-1 rounded-full border border-[#35373b] bg-[#222529] px-2 py-0.5 text-[11px] text-[#c9c7c7] hover:border-slate-500">
                      🚀 <span>5</span>
                    </button>
                    <button className="flex items-center gap-1 rounded-full border border-[#35373b] bg-[#222529] px-2 py-0.5 text-[11px] text-[#c9c7c7] hover:border-slate-500">
                      👀 <span>2</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Quick Triggers Strip */}
          <div className="flex items-center gap-2 border-t border-[#35373b] bg-[#1a1d21] px-5 py-2 text-xs">
            <span className="text-[#9b9999]">Simulate:</span>
            <button
              onClick={() => onSimulateScenario('urgent')}
              className="rounded bg-red-900/40 px-2 py-0.5 text-[11px] text-red-200 hover:bg-red-900/60"
            >
              🔥 P1 Production Bug
            </button>
            <button
              onClick={() => onSimulateScenario('deadline')}
              className="rounded bg-amber-900/40 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-900/60"
            >
              📅 Review Deadline
            </button>
            <button
              onClick={() => onSimulateScenario('task')}
              className="rounded bg-blue-900/40 px-2 py-0.5 text-[11px] text-blue-200 hover:bg-blue-900/60"
            >
              📋 Review Request
            </button>
          </div>

          {/* Slack Composer */}
          <form onSubmit={handleSend} className="m-4 rounded-lg border border-[#35373b] bg-[#222529]">
            <div className="flex items-center gap-1 border-b border-[#35373b] px-3 py-1.5 text-[#9b9999]">
              <button type="button" className="p-1 hover:text-white"><Bold size={14} /></button>
              <button type="button" className="p-1 hover:text-white"><Italic size={14} /></button>
              <button type="button" className="p-1 hover:text-white"><Link2 size={14} /></button>
              <button type="button" className="p-1 hover:text-white"><List size={14} /></button>
              <button type="button" className="p-1 hover:text-white"><Code size={14} /></button>
            </div>
            <div className="flex items-center px-3 py-2">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={`Message #${activeChat.conversationName.replace('#', '')}`}
                className="flex-1 bg-transparent text-xs text-white placeholder-[#9b9999] outline-none"
              />
              <button
                type="submit"
                disabled={!inputText.trim()}
                className="flex h-7 w-7 items-center justify-center rounded bg-[#007a5a] text-white transition hover:bg-[#148567] disabled:opacity-30"
              >
                <Send size={13} />
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}
