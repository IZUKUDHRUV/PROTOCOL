import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  MessageCircle,
  Minimize2,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';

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
  onAction?: (action: AssistantAction) => void;
  mode?: 'shopper' | 'merchant';
  pageContext?: { area?: string; productTitle?: string; role?: string };
  externalOpenSignal?: number;
}

const SHOPPER_STARTERS = [
  'What do the AI image transparency labels mean?',
  'Which products are currently in stock?',
  'Where can I track my order status?',
];

const MERCHANT_STARTERS = [
  'How do I export a validated Shopify CSV with multiple images?',
  'Explain Assessment A (Origin) vs Assessment B (Stock Matching).',
  'How do I connect Shopify or WooCommerce stores safely?',
  'Troubleshooting Gemini / Image Studio product fidelity checks',
];

const STORAGE_KEY_PREFIX = 'cg_assistant_history_v2_';

export const CustomerAssistantWidget: React.FC<CustomerAssistantWidgetProps> = ({
  onAction,
  mode = 'shopper',
  pageContext,
  externalOpenSignal = 0,
}) => {
  const storageKey = `${STORAGE_KEY_PREFIX}${mode}`;
  const defaultWelcome: ChatTurn = {
    id: 'welcome',
    role: 'assistant',
    text:
      mode === 'merchant'
        ? 'Hi! I’m your Catalog Genius Support & Merchant Copilot. Ask me about creating listings, Image Studio fidelity, AI authenticity reports, Shopify CSV exports, Shopify/WooCommerce integrations, or troubleshooting.'
        : 'Hi! I’m your Catalog Genius assistant. Ask me about products, stock, your orders, checkout steps, or what any AI Transparency photo badge means.',
  };

  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fallback to welcome turn
    }
    return [defaultWelcome];
  });

  useEffect(() => {
    if (externalOpenSignal > 0) {
      setIsOpen(true);
      setIsMinimized(false);
    }
  }, [externalOpenSignal]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(turns.slice(-24)));
    } catch {
      // Ignore storage quota errors
    }
  }, [turns, storageKey]);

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
        pageContext,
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

  const starters = mode === 'merchant' ? MERCHANT_STARTERS : SHOPPER_STARTERS;

  return (
    <div className="fixed bottom-5 right-5 z-50">
      {!isOpen || isMinimized ? (
        <div className="flex items-center gap-2">
          {isOpen && isMinimized && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close minimized chat"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E4E7] bg-white text-[#52525B] shadow-card hover:text-[#111827]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsOpen(true);
              setIsMinimized(false);
            }}
            aria-label="Open Catalog Genius support assistant"
            className="group inline-flex h-12 items-center gap-2 rounded-full bg-[#111827] px-4 text-xs font-semibold text-white shadow-elevated transition-all hover:scale-[1.02] hover:bg-[#DC2626]"
          >
            <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">
              {mode === 'merchant' ? 'Support Copilot' : 'Catalog Assistant'}
            </span>
          </button>
        </div>
      ) : (
        <div
          role="dialog"
          aria-label="Catalog Genius support chatbot"
          className="fixed bottom-4 left-3 right-3 sm:static flex h-[min(78dvh,510px)] sm:w-[390px] flex-col overflow-hidden rounded-2xl border border-[#E4E4E7] bg-white shadow-elevated transition-all"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#27272A] bg-[#111827] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#DC2626]">
                <Sparkles className="h-3.5 w-3.5 text-white" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="truncate text-xs font-bold">
                  {mode === 'merchant' ? 'Catalog Genius Copilot' : 'Catalog Genius Assistant'}
                </h3>
                <p className="truncate text-[10px] text-white/70">
                  {pageContext?.area ? `Context: ${pageContext.area}` : 'Live AI help & troubleshooting'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setTurns([defaultWelcome])}
                title="Clear conversation"
                aria-label="Clear conversation"
                className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                title="Minimise chat"
                aria-label="Minimise assistant"
                className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close assistant"
                className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-[#F8F7F4] p-3.5 text-xs">
            {turns.map((t) => (
              <div
                key={t.id}
                className={`flex flex-col ${t.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl border px-3 py-2 leading-relaxed whitespace-pre-line ${
                    t.role === 'user'
                      ? 'border-[#111827] bg-[#111827] text-white'
                      : 'border-[#E4E4E7] bg-white text-[#18181B]'
                  }`}
                >
                  {t.text}
                </div>
                {onAction && t.actions && t.actions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {t.actions.map((act, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onAction(act)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:border-[#DC2626] hover:text-[#DC2626]"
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
              <div className="inline-flex items-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-[11px] text-[#52525B]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#DC2626]" />
                Typing response…
              </div>
            )}

            {turns.length <= 1 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#71717A]">
                  Suggested Questions
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {starters.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendMessage(q)}
                      className="rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-[#3F3F46] hover:border-[#111827] hover:text-[#111827]"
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
            className="flex items-center gap-2 border-t border-[#E4E4E7] bg-white p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                mode === 'merchant'
                  ? 'Ask about exports, forensics, Studio, or integrations…'
                  : 'Ask about a product, order, or AI badge…'
              }
              className="flex-1 rounded-lg border border-[#D4D4D8] px-3 py-2 text-xs text-[#18181B] placeholder:text-[#A1A1AA] focus:border-[#111827] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center rounded-lg bg-[#DC2626] p-2 text-white hover:bg-[#B91C1C] disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
