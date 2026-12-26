import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  MessageCircle,
  Minus,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { FormattedAiMessage } from './FormattedAiMessage';

export interface AssistantAction {
  type: 'open_product' | 'open_cart' | 'open_orders';
  label: string;
  productId?: string;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: AssistantAction[];
}

interface CustomerAssistantWidgetProps {
  onAction: (action: AssistantAction) => void;
  currentProductId?: string | null;
  elevateMobile?: boolean;
}

const DEFAULT_WELCOME_TURN: ChatTurn = {
  id: 'welcome',
  role: 'assistant',
  text: 'Hi! I’m your Catalog Genius assistant. Ask me about products, stock, your orders, checkout steps, or what any AI Transparency photo badge means.',
};

const STARTER_PROMPTS = [
  'What do the AI image transparency labels mean?',
  'Which products are currently in stock?',
  'Where can I track my order status?',
  'How do I tell if a photo is seller-declared or studio AI?',
];

export const CustomerAssistantWidget: React.FC<CustomerAssistantWidgetProps> = ({
  onAction,
  currentProductId = null,
  elevateMobile = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>(() => {
    try {
      const saved = localStorage.getItem('cg_assistant_turns');
      if (saved) {
        const parsed = JSON.parse(saved) as ChatTurn[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.slice(-24);
      }
    } catch {
      // ignore
    }
    return [DEFAULT_WELCOME_TURN];
  });

  useEffect(() => {
    try {
      localStorage.setItem('cg_assistant_turns', JSON.stringify(turns.slice(-24)));
    } catch {
      // ignore
    }
  }, [turns]);

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || isSending) return;

    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };

    const history = turns.map((t) => ({ role: t.role, text: t.text }));
    setTurns((prev) => [...prev, userTurn]);
    setInput('');
    setIsSending(true);

    try {
      const res = await api.customerChat({
        message: clean,
        history,
        currentProductId,
      });
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          actions: res.suggestedActions,
        },
      ]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : 'Sorry, I ran into an issue answering that. Please try again.',
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className={`fixed right-3 sm:bottom-5 sm:right-5 z-40 ${
        elevateMobile
          ? 'bottom-20'
          : 'bottom-[max(0.85rem,env(safe-area-inset-bottom))]'
      }`}
    >
      {!isOpen || isMinimized ? (
        <button
          type="button"
          onClick={() => {
            setIsOpen(true);
            setIsMinimized(false);
          }}
          aria-label="Open Catalog Genius shopping assistant"
          title="Catalog Genius AI Assistant"
          className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#444444] bg-[#121212] text-white shadow-elevated transition hover:scale-105 hover:border-white hover:bg-white hover:text-[#0A0A0A]"
        >
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
        </button>
      ) : (
        <div
          role="dialog"
          aria-label="Catalog Genius shopping assistant"
          className="fixed bottom-3 left-3 right-3 sm:static flex h-[min(78dvh,500px)] sm:w-[380px] flex-col overflow-hidden rounded-none border border-[#333333] bg-[#0A0A0A] shadow-elevated"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#262626] bg-[#121212] px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em]">
                  Catalog Genius AI
                </h3>
                <p className="text-[10px] text-[#8E8E93]">
                  Shopping help, order status &amp; transparency guide
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                aria-label="Minimize assistant"
                className="rounded-none p-1 text-[#8E8E93] hover:bg-[#1F1F1F] hover:text-white"
              >
                <Minus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setIsMinimized(false);
                }}
                aria-label="Close assistant"
                className="rounded-none p-1 text-[#8E8E93] hover:bg-[#1F1F1F] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-[#0A0A0A] p-3.5 text-xs">
            {turns.map((t) => (
              <div
                key={t.id}
                className={`flex flex-col ${
                  t.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-none border px-3 py-2 leading-relaxed ${
                    t.role === 'user'
                      ? 'border-white bg-white text-[#0A0A0A]'
                      : 'border-[#262626] bg-[#121212] text-white'
                  }`}
                >
                  {t.role === 'assistant' ? <FormattedAiMessage text={t.text} /> : t.text}
                </div>
                {t.actions && t.actions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {t.actions.map((act, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onAction(act)}
                        className="inline-flex items-center gap-1 rounded-none border border-[#333333] bg-[#121212] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white hover:border-white"
                      >
                        {act.label}
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {isSending && (
              <div className="inline-flex items-center gap-2 rounded-none border border-[#262626] bg-[#121212] px-3 py-2 text-[11px] text-[#A1A1AA]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                Thinking…
              </div>
            )}

            {turns.length <= 1 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                  Quick Questions
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendMessage(q)}
                      className="rounded-none border border-[#262626] bg-[#121212] px-2.5 py-1.5 text-left text-[11px] font-medium text-[#A1A1AA] hover:border-white hover:text-white"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2 border-t border-[#262626] bg-[#121212] p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about products, orders, or AI badges…"
              className="flex-1 rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white placeholder:text-[#77736D] focus:border-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center rounded-none border border-white bg-white p-2 text-[#0A0A0A] hover:bg-transparent hover:text-white disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
