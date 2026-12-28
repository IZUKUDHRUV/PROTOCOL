import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import { Order, ProductListing, ProductReview } from '../types/catalog';
import { FormattedAiMessage, stripMarkdownForPlainCopy } from './FormattedAiMessage';

interface AdminReviewChatPanelProps {
  products: ProductListing[];
  orders: Order[];
  onToast: (msg: string) => void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  model?: string;
  targetReviewId?: string;
}

const COPILOT_STARTER_PROMPTS = [
  'Summarize recent customer reviews and spot any recurring issues.',
  'Which products currently have AI Transparency alerts or low stock?',
  'Draft an empathetic response for unaddressed customer feedback.',
  'How are verified-buyer orders and catalog inventory looking overall?',
];

export const AdminReviewChatPanel: React.FC<AdminReviewChatPanelProps> = ({
  products,
  orders,
  onToast,
}) => {
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'unreplied' | 'low'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingReviewId, setSavingReviewId] = useState<string | null>(null);

  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hello! I’m your dedicated Customer Review & Store Copilot next to AI Transparency. Ask me to summarize customer reviews, spot complaints about product photos or quality, draft honest seller responses, or audit AI Transparency alerts and stock.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);

  const loadReviews = async () => {
    setIsLoadingReviews(true);
    try {
      const list = await api.listReviews();
      setReviews(list);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load customer reviews.');
    } finally {
      setIsLoadingReviews(false);
    }
  };

  useEffect(() => {
    void loadReviews();
  }, []);

  const metrics = useMemo(() => {
    const total = reviews.length;
    const unreplied = reviews.filter((r) => !r.adminReply).length;
    const lowRated = reviews.filter((r) => r.rating <= 3).length;
    const avg =
      total > 0
        ? (reviews.reduce((sum, r) => sum + r.rating, 0) / total).toFixed(1)
        : '—';
    return { total, unreplied, lowRated, avg };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    return reviews.filter((r) => {
      if (filterMode === 'unreplied') return !r.adminReply;
      if (filterMode === 'low') return r.rating <= 3;
      return true;
    });
  }, [reviews, filterMode]);

  const sendCopilotPrompt = async (promptText: string, targetReviewId?: string) => {
    const clean = promptText.trim();
    if (!clean || isChatLoading) return;

    const history = chatTurns.map((t) => ({ role: t.role, text: t.text }));
    setChatTurns((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: clean },
    ]);
    setChatInput('');
    setIsChatLoading(true);

    try {
      const res = await api.adminReviewChat({ message: clean, history });
      setChatTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          model: res.model,
          targetReviewId,
        },
      ]);
    } catch (err) {
      setChatTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : 'Unable to reach AI Review Copilot right now.',
        },
      ]);
    } finally {
      setIsChatLoading(false);
    }
  };

  const handleSaveReply = async (reviewId: string) => {
    const replyText = (replyDrafts[reviewId] ?? '').trim();
    if (!replyText) {
      onToast('Please enter a seller reply before saving.');
      return;
    }
    setSavingReviewId(reviewId);
    try {
      const updated = await api.updateAdminReview(reviewId, { adminReply: replyText });
      setReviews((prev) => prev.map((r) => (r.id === reviewId ? updated : r)));
      onToast('Seller reply published to the storefront.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save reply.');
    } finally {
      setSavingReviewId(null);
    }
  };

  const handleToggleVisibility = async (review: ProductReview) => {
    const nextStatus = review.status === 'published' ? 'hidden' : 'published';
    setSavingReviewId(review.id);
    try {
      const updated = await api.updateAdminReview(review.id, { status: nextStatus });
      setReviews((prev) => prev.map((r) => (r.id === review.id ? updated : r)));
      onToast(`Review marked ${nextStatus}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update review status.');
    } finally {
      setSavingReviewId(null);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    setSavingReviewId(reviewId);
    try {
      await api.deleteAdminReview(reviewId);
      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
      onToast('Customer review removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete review.');
    } finally {
      setSavingReviewId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Metrics Bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-muted">Customer Reviews</p>
          <p className="mt-1 font-serif text-3xl text-espresso font-medium lining-nums">{metrics.total}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-muted">Average Rating</p>
          <p className="mt-1 font-serif text-3xl text-terracotta-deep font-medium lining-nums">
            {metrics.avg} <span className="text-xs font-normal text-muted">/ 5★</span>
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-muted">Awaiting Reply</p>
          <p className="mt-1 font-serif text-3xl text-warning font-medium lining-nums">{metrics.unreplied}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-muted">Catalog & Orders</p>
          <p className="mt-1 font-mono text-sm font-medium text-espresso">
            {products.length} items • {orders.length} orders
          </p>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: CUSTOMER REVIEWS FEED */}
        <section className="lg:col-span-5 rounded-xl border border-line bg-surface p-4 shadow-soft flex flex-col max-h-[460px] lg:max-h-[680px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">Customer Reviews Queue</h2>
              <p className="text-[11px] text-muted">
                Verify feedback, moderate visibility, or draft AI replies.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadReviews()}
              disabled={isLoadingReviews}
              className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:bg-sandstone/60"
            >
              <RefreshCw
                className={`h-3 w-3 ${isLoadingReviews ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: `All (${metrics.total})` },
                { id: 'unreplied', label: `Needs Reply (${metrics.unreplied})` },
                { id: 'low', label: `≤3 Stars (${metrics.lowRated})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                  filterMode === f.id
                    ? 'border-terracotta bg-success-tint text-success'
                    : 'border-line bg-canvas text-muted'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="mt-3 flex-1 overflow-y-auto space-y-3 pr-1">
            {isLoadingReviews ? (
              <div className="py-12 text-center text-xs text-muted">
                Loading customer reviews...
              </div>
            ) : filteredReviews.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line bg-canvas p-6 text-center text-xs text-muted">
                No customer reviews in this view yet. Shoppers can submit ratings and reviews from
                any product page in Storefront View.
              </div>
            ) : (
              filteredReviews.map((review) => (
                <div
                  key={review.id}
                  className={`rounded-xl border p-3.5 space-y-2.5 ${
                    review.status === 'hidden'
                      ? 'border-gold bg-gold-tint/60'
                      : 'border-line bg-canvas/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-espresso">
                        {review.productTitle || review.productId}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                        <span className="font-medium text-espresso">
                          {review.displayName}
                        </span>
                        <span className="text-muted">@{review.username}</span>
                        {review.verifiedPurchase && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-success-tint px-1.5 py-0.5 text-[10px] font-medium text-success">
                            <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                            Verified Buyer
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          className={`h-3 w-3 ${
                            i < review.rating
                              ? 'fill-gold text-gold'
                              : 'text-line-strong'
                          }`}
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-muted">{review.comment}</p>

                  {review.adminReply && (
                    <div className="rounded-lg border border-success-line bg-success-tint/60 p-2.5 text-[11px] text-success">
                      <span className="font-medium">Seller Reply: </span>
                      {review.adminReply}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void sendCopilotPrompt(
                          `Draft a polite, transparent seller reply (2-4 sentences, ready to copy) for this ${review.rating}-star customer review on "${review.productTitle || review.productId}" by @${review.username}: "${review.comment}"`,
                          review.id
                        )
                      }
                      disabled={isChatLoading}
                      className="inline-flex items-center gap-1 rounded-full border border-terracotta bg-success-tint px-2 py-1 text-[11px] font-medium text-success hover:bg-success-tint"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      Draft AI Reply
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleVisibility(review)}
                      disabled={savingReviewId === review.id}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-1 text-[11px] font-medium text-muted hover:bg-sandstone/60"
                    >
                      {review.status === 'published' ? (
                        <>
                          <EyeOff className="h-3 w-3" aria-hidden="true" /> Hide
                        </>
                      ) : (
                        <>
                          <Eye className="h-3 w-3" aria-hidden="true" /> Publish
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteReview(review.id)}
                      disabled={savingReviewId === review.id}
                      aria-label="Delete review"
                      className="ml-auto rounded-full border border-line bg-surface p-1 text-muted hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Inline Reply Editor */}
                  <div className="flex gap-1.5 pt-1">
                    <input
                      type="text"
                      value={replyDrafts[review.id] ?? review.adminReply ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({
                          ...prev,
                          [review.id]: e.target.value,
                        }))
                      }
                      placeholder="Write official seller response..."
                      className="min-w-0 flex-1 rounded-lg border border-line bg-paper px-2.5 py-1 text-xs focus:border-terracotta focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingReviewId === review.id}
                      onClick={() => void handleSaveReply(review.id)}
                      className="rounded-full bg-terracotta px-2.5 py-1 text-[11px] font-medium text-white hover:bg-terracotta-hover disabled:opacity-50"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: DEDICATED AI REVIEW & SUPPORT CHATBOT */}
        <section className="lg:col-span-7 rounded-xl border border-line bg-surface shadow-soft flex flex-col h-[min(74dvh,560px)] lg:h-[680px] overflow-hidden">
          <div className="flex items-center justify-between border-b border-line bg-terracotta px-5 py-3.5 text-white">
            <div className="flex items-center gap-2.5">
              <MessageSquareText className="h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="font-serif text-2xl font-medium tracking-tight">Customer Review &amp; Operations AI Chatbot</h2>
                <p className="text-[11px] text-white/80">
                  Analyze reviews, draft replies, &amp; inspect AI Transparency + stock issues
                </p>
              </div>
            </div>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-medium">
              Grounded Copilot
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-canvas">
            {chatTurns.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${
                  turn.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-2.5 text-xs leading-relaxed ${
                    turn.role === 'user'
                      ? 'bg-sandstone text-espresso rounded-br-sm'
                      : 'bg-surface border border-line text-espresso rounded-bl-sm shadow-soft'
                  }`}
                >
                  {turn.role === 'assistant' ? (
                    <FormattedAiMessage text={turn.text} />
                  ) : (
                    turn.text
                  )}
                </div>
                {turn.targetReviewId && turn.role === 'assistant' && (
                  <button
                    type="button"
                    onClick={() =>
                      setReplyDrafts((prev) => ({
                        ...prev,
                        [turn.targetReviewId!]: stripMarkdownForPlainCopy(turn.text),
                      }))
                    }
                    className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-terracotta bg-success-tint px-2.5 py-1 text-[11px] font-medium text-success hover:bg-success-tint"
                  >
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    Fill into Review Reply Box
                  </button>
                )}
              </div>
            ))}

            {isChatLoading && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <Loader2 className="h-4 w-4 animate-spin text-terracotta-deep" />
                Analyzing catalog, reviews &amp; AI Transparency records...
              </div>
            )}
          </div>

          <div className="border-t border-line bg-surface px-4 py-2.5 flex flex-wrap gap-1.5">
            {COPILOT_STARTER_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isChatLoading}
                onClick={() => void sendCopilotPrompt(q)}
                className="rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-muted hover:border-terracotta hover:text-terracotta-deep disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendCopilotPrompt(chatInput);
            }}
            className="flex items-center gap-2 border-t border-line bg-surface p-3.5"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask about customer reviews, draft a reply, or check AI Transparency..."
              className="flex-1 rounded-lg border border-line bg-paper px-3.5 py-2 text-xs text-espresso focus:border-terracotta focus:outline-none"
            />
            <button
              type="submit"
              disabled={!chatInput.trim() || isChatLoading}
              className="inline-flex items-center gap-1.5 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white hover:bg-terracotta-hover disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Ask Copilot
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
