import React, { useState } from 'react';
import {
  ArrowRight,
  Loader2,
  MessageCircle,
  Send,
  Sparkles,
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
  onAction: (action: AssistantAction) => void;
  elevateMobile?: boolean;
}

const STARTER_PROMPTS = [
  'What do the AI image transparency labels mean?',
  'Which products are currently in stock?',
  'Where can I track my order status?',
  'How do I tell if a photo is seller-declared or studio AI?',
];

export const CustomerAssistantWidget: React.FC<CustomerAssistantWidgetProps> = ({
  onAction,
  elevateMobile = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hi! I’m your Catalog Genius assistant. Ask me about products, stock, your orders, checkout steps, or what any AI Transparency photo badge means.',
    },
  ]);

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
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Open Catalog Genius shopping assistant"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191919] px-4 py-2.5 text-xs font-semibold text-white shadow-elevated transition hover:bg-[#A85D35]"
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          Shopping Assistant
        </button>
      ) : (
        <div
          role="dialog"
          aria-label="Catalog Genius shopping assistant"
          className="fixed bottom-3 left-3 right-3 sm:static flex h-[min(78dvh,500px)] sm:w-[380px] flex-col overflow-hidden rounded-2xl border border-[#E4E0D8] bg-white shadow-elevated"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#E4E0D8] bg-[#191919] px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-xs font-bold">Catalog Genius Assistant</h3>
                <p className="text-[10px] text-white/80">
                  Shopping help, order status &amp; AI label guide
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close assistant"
              className="rounded-lg p-1 text-white/80 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-[#F8F7F3] p-3.5 text-xs">
            {turns.map((t) => (
              <div
                key={t.id}
                className={`flex flex-col ${
                  t.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl border px-3 py-2 leading-relaxed whitespace-pre-line ${
                    t.role === 'user'
                      ? 'border-[#E4E0D8] bg-[#EEECE5] text-[#191919]'
                      : 'border-[#E4E0D8] bg-white text-[#191919]'
                  }`}
                >
                  {t.text}
                </div>
                {t.actions && t.actions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {t.actions.map((act, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onAction(act)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E4E0D8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#A85D35] hover:bg-[#EEECE5]"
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
              <div className="inline-flex items-center gap-2 rounded-xl border border-[#E5E2DC] bg-white px-3 py-2 text-[11px] text-[#57534E]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1B4332]" />
                Thinking…
              </div>
            )}

            {turns.length <= 1 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#78716C]">
                  Quick Questions
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendMessage(q)}
                      className="rounded-lg border border-[#E5E2DC] bg-white px-2.5 py-1 text-left text-[11px] font-medium text-[#44403C] hover:border-[#1B4332] hover:text-[#1B4332]"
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
            className="flex items-center gap-2 border-t border-[#E5E2DC] bg-white p-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about a product, order, or AI badge…"
              className="flex-1 rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center rounded-lg bg-[#191919] p-2 text-white hover:bg-[#A85D35] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
