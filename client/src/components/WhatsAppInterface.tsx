import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock3,
  MoreVertical,
  Paperclip,
  Phone,
  Plus,
  Search,
  Send,
  Smile,
  Sparkles,
  Video,
  X,
  AlertTriangle,
  MessageSquare,
} from 'lucide-react';
import type { CatchUpMessage, Conversation } from '../types';

export function WhatsAppInterface({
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
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'unread' | 'groups'>('all');
  const [showAiDrawer, setShowAiDrawer] = useState(false);
  const [quickReplyText, setQuickReplyText] = useState('');

  const waConversations = conversations.filter((c) => c.source === 'whatsapp');
  const activeChat =
    waConversations.find((c) => c.id === selectedId) || waConversations[0] || null;

  const filteredList = waConversations.filter((c) => {
    if (filterType === 'unread' && c.unreadCount === 0) return false;
    if (filterType === 'groups' && !c.isGroup) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        c.conversationName.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputText.trim() || !activeChat) return;
    onSendMessage(activeChat.id, inputText.trim(), 'You');
    setInputText('');
  };

  const applyQuickReply = (text: string) => {
    if (!activeChat) return;
    onSendMessage(activeChat.id, text, 'You');
  };

  return (
    <div className="whatsapp-app-container flex h-[calc(100vh-68px)] w-full overflow-hidden bg-[#0c1317] font-sans text-[#e9edef]">
      {/* LEFT CHAT LIST PANE */}
      <aside className="whatsapp-sidebar flex w-full flex-col border-r border-[#202c33] bg-[#111b21] md:w-[380px] lg:w-[420px]">
        {/* Profile & Controls Top Bar */}
        <div className="flex h-[60px] items-center justify-between bg-[#202c33] px-4 py-2">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00a884] font-bold text-white shadow-md">
              <span className="text-sm font-semibold">ME</span>
            </div>
            <div>
              <p className="text-sm font-medium leading-none text-[#e9edef]">WhatsApp Web</p>
              <p className="text-[11px] text-[#00a884]">● Online & Synced</p>
            </div>
          </div>
          <div className="flex items-center gap-1 text-[#aebac1]">
            <button
              onClick={() => onSimulateScenario('urgent')}
              title="Simulate incoming WhatsApp message"
              className="flex items-center gap-1.5 rounded-full bg-[#00a884]/20 px-2.5 py-1 text-xs font-medium text-[#00a884] hover:bg-[#00a884]/30"
            >
              <Plus size={14} />
              Simulate Msg
            </button>
            <button className="rounded-full p-2 hover:bg-[#374248]">
              <MoreVertical size={18} />
            </button>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="border-b border-[#202c33] bg-[#111b21] p-2.5">
          <div className="flex items-center rounded-lg bg-[#202c33] px-3 py-1.5">
            <Search size={16} className="mr-3 text-[#8696a0]" />
            <input
              type="text"
              placeholder="Search or start new chat"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-transparent text-sm text-[#e9edef] placeholder-[#8696a0] outline-none"
            />
          </div>
          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              onClick={() => setFilterType('all')}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                filterType === 'all'
                  ? 'bg-[#00a884] text-[#111b21]'
                  : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              All
            </button>
            <button
              onClick={() => setFilterType('unread')}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                filterType === 'unread'
                  ? 'bg-[#00a884] text-[#111b21]'
                  : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              Unread
            </button>
            <button
              onClick={() => setFilterType('groups')}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                filterType === 'groups'
                  ? 'bg-[#00a884] text-[#111b21]'
                  : 'bg-[#202c33] text-[#8696a0] hover:text-[#e9edef]'
              }`}
            >
              Groups
            </button>
          </div>
        </div>

        {/* WhatsApp Chat List */}
        <div className="flex-1 overflow-y-auto">
          {filteredList.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#8696a0]">No chats match your filter.</div>
          ) : (
            filteredList.map((chat) => {
              const isSelected = activeChat?.id === chat.id;
              const lastMsg = chat.messages[chat.messages.length - 1];
              return (
                <div
                  key={chat.id}
                  onClick={() => onSelectConversation(chat.id)}
                  className={`flex cursor-pointer items-center gap-3 border-b border-[#202c33]/60 px-3.5 py-3 transition hover:bg-[#202c33] ${
                    isSelected ? 'bg-[#2a3942]' : ''
                  }`}
                >
                  <div
                    className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full font-bold text-white shadow-sm ${
                      chat.color === 'green'
                        ? 'bg-[#00a884]'
                        : chat.color === 'mint'
                          ? 'bg-[#008069]'
                          : chat.color === 'coral'
                            ? 'bg-[#d9534f]'
                            : 'bg-[#536b8e]'
                    }`}
                  >
                    {chat.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <h4 className="truncate text-sm font-semibold text-[#e9edef]">
                        {chat.conversationName}
                      </h4>
                      <span className="text-[11px] text-[#8696a0]">{chat.lastActivity}</span>
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <p className="truncate text-xs text-[#8696a0]">
                        {lastMsg?.isOutgoing ? '✓✓ ' : ''}
                        {lastMsg ? `${lastMsg.sender}: ${lastMsg.text}` : chat.summary}
                      </p>
                      {chat.unreadCount > 0 && (
                        <span className="ml-2 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#00a884] px-1 text-[11px] font-bold text-[#111b21]">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT CONVERSATION PANE */}
      {activeChat ? (
        <section className="whatsapp-chat relative flex flex-1 flex-col bg-[#0b141a]">
          {/* WhatsApp Header */}
          <header className="flex h-[60px] items-center justify-between border-b border-[#202c33] bg-[#202c33] px-4 py-2">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-full font-bold text-white ${
                  activeChat.color === 'green' ? 'bg-[#00a884]' : 'bg-[#008069]'
                }`}
              >
                {activeChat.initials}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#e9edef]">
                  {activeChat.conversationName}
                </h3>
                <p className="text-[11px] text-[#8696a0]">
                  {activeChat.statusText ?? 'online'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 text-[#aebac1]">
              {/* CATCH UP AI BADGE BUTTON */}
              <button
                onClick={() => setShowAiDrawer(!showAiDrawer)}
                className="flex items-center gap-1.5 rounded-full border border-[#00a884]/40 bg-[#00a884]/15 px-3 py-1.5 text-xs font-semibold text-[#25d366] transition hover:bg-[#00a884]/25"
              >
                <Sparkles size={14} className="animate-pulse text-[#25d366]" />
                <span>What Did I Miss?</span>
                {activeChat.actionItems.length > 0 && (
                  <span className="ml-1 rounded-full bg-[#00a884] px-1.5 py-0.2 text-[10px] font-bold text-[#111b21]">
                    {activeChat.actionItems.length}
                  </span>
                )}
              </button>

              <button className="rounded-full p-2 hover:bg-[#374248]">
                <Video size={18} />
              </button>
              <button className="rounded-full p-2 hover:bg-[#374248]">
                <Phone size={17} />
              </button>
              <button className="rounded-full p-2 hover:bg-[#374248]">
                <Search size={18} />
              </button>
              <button className="rounded-full p-2 hover:bg-[#374248]">
                <MoreVertical size={18} />
              </button>
            </div>
          </header>

          {/* AI Banner in chat */}
          <div className="flex items-center justify-between border-b border-[#00a884]/30 bg-[#005c4b]/30 px-4 py-2 text-xs text-[#c1f3da]">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-[#00a884]" />
              <span>
                <strong>AI Catch-Up Ready:</strong> {activeChat.summary}
              </span>
            </div>
            <button
              onClick={() => setShowAiDrawer(true)}
              className="text-xs font-semibold text-[#00a884] underline hover:text-white"
            >
              Expand Insights →
            </button>
          </div>

          {/* Chat Messages Wallpaper & Feed */}
          <div
            className="flex-1 overflow-y-auto p-4 md:p-6"
            style={{
              backgroundImage:
                'radial-gradient(circle at 50% 50%, rgba(17, 27, 33, 0.88), rgba(11, 20, 26, 0.98))',
            }}
          >
            {/* Date Tag */}
            <div className="my-3 flex justify-center">
              <span className="rounded-lg bg-[#182229] px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-[#8696a0] shadow-sm">
                Today
              </span>
            </div>

            {/* Message Flow */}
            <div className="space-y-3">
              {activeChat.messages.map((msg) => {
                const isOut = Boolean(msg.isOutgoing);
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isOut ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`relative max-w-[85%] rounded-2xl px-3.5 py-2 shadow-sm md:max-w-[70%] ${
                        isOut
                          ? 'rounded-tr-xs bg-[#005c4b] text-[#e9edef]'
                          : 'rounded-tl-xs bg-[#202c33] text-[#e9edef]'
                      }`}
                    >
                      {!isOut && (
                        <p className="mb-0.5 text-[11px] font-bold text-[#53bdeb]">
                          {msg.sender}
                        </p>
                      )}
                      <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{msg.text}</p>
                      <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#8696a0]">
                        <span>{msg.timestamp}</span>
                        {isOut && <CheckCheck size={14} className="text-[#53bdeb]" />}
                      </div>

                      {msg.priority === 'urgent' && (
                        <div className="mt-1 flex items-center gap-1 rounded bg-red-900/40 px-1.5 py-0.5 text-[10px] text-red-200">
                          <AlertTriangle size={11} /> Urgent item detected
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* QUICK SCENARIO SIMULATOR STRIP */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[#202c33] bg-[#111b21] px-4 py-2 text-xs">
            <span className="font-medium text-[#8696a0]">Simulate Incoming:</span>
            <button
              onClick={() => onSimulateScenario('urgent')}
              className="rounded-full bg-red-500/20 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/30"
            >
              🚨 Urgent Bug Report
            </button>
            <button
              onClick={() => onSimulateScenario('deadline')}
              className="rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/30"
            >
              ⏰ New Review Deadline
            </button>
            <button
              onClick={() => onSimulateScenario('task')}
              className="rounded-full bg-blue-500/20 px-2.5 py-1 text-[11px] font-medium text-blue-300 hover:bg-blue-500/30"
            >
              📋 Assign Task to Dhruv
            </button>
            <button
              onClick={() => onSimulateScenario('casual')}
              className="rounded-full bg-slate-700/60 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700"
            >
              ☕ Casual Banter
            </button>
          </div>

          {/* WhatsApp Bottom Input Bar */}
          <form
            onSubmit={handleSend}
            className="flex items-center gap-2 bg-[#202c33] px-3 py-2.5"
          >
            <button
              type="button"
              className="rounded-full p-2 text-[#8696a0] hover:text-[#e9edef]"
            >
              <Smile size={20} />
            </button>
            <button
              type="button"
              className="rounded-full p-2 text-[#8696a0] hover:text-[#e9edef]"
            >
              <Paperclip size={20} />
            </button>
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder="Type a message (press Enter to send)"
              className="flex-1 rounded-lg bg-[#2a3942] px-4 py-2.5 text-sm text-[#e9edef] placeholder-[#8696a0] outline-none"
            />
            <button
              type="submit"
              disabled={!inputText.trim()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00a884] text-[#111b21] transition hover:bg-[#008069] disabled:opacity-40"
            >
              <Send size={18} />
            </button>
          </form>

          {/* IN-APP AI CATCH-UP SLIDE DRAWER */}
          {showAiDrawer && (
            <div className="absolute inset-y-0 right-0 z-30 flex w-full flex-col border-l border-[#202c33] bg-[#111b21] shadow-2xl md:w-[380px] lg:w-[420px]">
              <div className="flex h-[60px] items-center justify-between border-b border-[#202c33] bg-[#202c33] px-4">
                <div className="flex items-center gap-2">
                  <Sparkles size={18} className="text-[#00a884]" />
                  <h3 className="font-semibold text-[#e9edef]">WhatsApp AI Catch-Up</h3>
                </div>
                <button
                  onClick={() => setShowAiDrawer(false)}
                  className="rounded-full p-1.5 text-[#8696a0] hover:bg-[#2a3942] hover:text-[#e9edef]"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto p-4 text-sm">
                {/* 30-sec summary */}
                <div className="rounded-xl border border-[#00a884]/30 bg-[#005c4b]/20 p-4">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#00a884]">
                    <Sparkles size={13} />
                    <span>Executive Summary</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#e9edef]">
                    {activeChat.summary}
                  </p>
                </div>

                {/* Action Items */}
                <div>
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8696a0]">
                    <Check size={14} className="text-[#00a884]" />
                    <span>Action Items ({activeChat.actionItems.length})</span>
                  </h4>
                  <div className="mt-2 space-y-2">
                    {activeChat.actionItems.length === 0 ? (
                      <p className="text-xs text-[#8696a0]">No action items detected in this chat.</p>
                    ) : (
                      activeChat.actionItems.map((task) => (
                        <label
                          key={task.id}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#202c33] bg-[#182229] p-2.5 transition hover:border-[#00a884]/50 ${
                            task.done ? 'opacity-60' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={task.done}
                            onChange={() => onToggleTask(activeChat.id, task.id)}
                            className="mt-0.5 h-4 w-4 rounded accent-[#00a884]"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-medium text-[#e9edef] ${
                                task.done ? 'line-through text-[#8696a0]' : ''
                              }`}
                            >
                              {task.title}
                            </p>
                            <p className="mt-0.5 text-[10px] text-[#8696a0]">
                              Due: {task.due}
                            </p>
                          </div>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                {/* Deadlines */}
                <div>
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8696a0]">
                    <Clock3 size={14} className="text-amber-400" />
                    <span>Deadlines & Milestones</span>
                  </h4>
                  <div className="mt-2 space-y-2">
                    {activeChat.deadlines.length === 0 ? (
                      <p className="text-xs text-[#8696a0]">No deadlines in this conversation.</p>
                    ) : (
                      activeChat.deadlines.map((dl) => (
                        <div
                          key={dl.id}
                          className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200"
                        >
                          <p className="font-semibold">{dl.title}</p>
                          <p className="mt-0.5 text-[11px] text-amber-300/80">{dl.when}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Quick AI Replies */}
                <div>
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#8696a0]">
                    <MessageSquare size={14} className="text-[#53bdeb]" />
                    <span>Suggested Quick Replies</span>
                  </h4>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {[
                      'I am working on the dashboard and will push before Thursday evening.',
                      'Got it! Scheduled the final review for Friday at 5 PM.',
                      'All verified and working properly on my end.',
                    ].map((reply, idx) => (
                      <button
                        key={idx}
                        onClick={() => applyQuickReply(reply)}
                        className="rounded-lg border border-[#202c33] bg-[#182229] p-2 text-left text-xs text-[#e9edef] transition hover:border-[#00a884] hover:bg-[#202c33]"
                      >
                        💬 "{reply}"
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-[#8696a0]">
          <h2 className="text-xl font-bold text-white">Select a WhatsApp Conversation</h2>
          <p className="mt-2 text-sm">Choose a chat to view messages and catch-up summaries.</p>
        </div>
      )}
    </div>
  );
}
