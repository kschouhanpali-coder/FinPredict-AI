import React, { useEffect, useRef, useState } from 'react';
import { Bot, RotateCcw, Send, Sparkles, User } from 'lucide-react';
import type { InsightAction, InsightFacts } from '@spendwise/shared';
import { api } from '../api/client';
import { useAppContext } from '../hooks/useAppContext';
import { formatMoney, formatShortMonth } from '../utils/format';

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  actions?: InsightAction[];
  facts?: InsightFacts;
  source?: 'groq' | 'local' | 'template';
}

const QUICK_PROMPTS = [
  'Where did I spend the most?',
  'How can I save money this month?',
  'Show my recurring bills',
  'What is my month-end forecast?',
  'Any unusual charges?',
];

function renderInlineMarkdown(text: string): React.ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, i) => {
    if (token.startsWith('**') && token.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`')) {
      return (
        <code
          key={i}
          className="rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[12px] font-medium text-emerald-900"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{token}</React.Fragment>;
  });
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(line.trim());
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function renderFormattedText(text: string, isUser = false): React.ReactNode {
  if (isUser) {
    return <span>{text}</span>;
  }

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-3 border-slate-200" />);
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = headingMatch[2]!;
      blocks.push(
        <div
          key={`h-${i}`}
          className={`flex items-center gap-2 border-b border-emerald-100 pb-1.5 font-bold tracking-tight text-[#0F3D2E] ${level === 1 ? 'text-base' : 'text-[14.5px]'
            }`}
        >
          <span className="h-3.5 w-1 rounded-full bg-emerald-500" />
          <span>{renderInlineMarkdown(content)}</span>
        </div>
      );
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const headers = parseTableRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = (lines[i] ?? '').trim();
        if (!rowLine || !rowLine.includes('|')) break;
        rows.push(parseTableRow(rowLine));
        i++;
      }

      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-1 overflow-x-auto rounded-xl border border-slate-200/90 bg-white shadow-2xs"
        >
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-emerald-50/70 text-[11px] font-semibold tracking-wider text-[#0F3D2E] uppercase">
              <tr>
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className={`px-3.5 py-2 whitespace-nowrap ${hIdx === headers.length - 1 ? 'text-right' : ''
                      }`}
                  >
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((cells, rIdx) => (
                <tr key={rIdx} className="transition-colors hover:bg-slate-50/80">
                  {cells.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`px-3.5 py-2 text-slate-700 ${cIdx === headers.length - 1
                        ? 'text-right font-semibold whitespace-nowrap text-slate-900 tabular-nums'
                        : ''
                        }`}
                    >
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1.5 pl-0.5">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-slate-700">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span>{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-1.5 pl-0.5">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-slate-700">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                {idx + 1}
              </span>
              <span>{renderInlineMarkdown(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Callout paragraph (e.g., **Key Takeaway:** or standalone **Key Takeaway** followed by a paragraph)
    if (/^\*\*(key takeaway|recommended|note|summary)/i.test(trimmed)) {
      let bodyText = trimmed;
      const isHeadingOnly = /^\*\*[^*]+\*\*:?$/.test(trimmed);
      if (isHeadingOnly) {
        let j = i + 1;
        while (j < lines.length && !(lines[j] ?? '').trim()) j++;
        if (j < lines.length) {
          bodyText = `${trimmed} ${(lines[j] ?? '').trim()}`;
          i = j;
        }
      }
      blocks.push(
        <div
          key={`note-${i}`}
          className="rounded-xl border border-emerald-200/80 bg-emerald-50/55 px-3.5 py-2.5 text-[13px] leading-relaxed text-slate-700"
        >
          {renderInlineMarkdown(bodyText)}
        </div>
      );
      i++;
      continue;
    }

    // Regular paragraph
    blocks.push(
      <p key={`p-${i}`} className="text-[13.5px] leading-relaxed text-slate-700">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
    i++;
  }

  return <div className="space-y-2.5">{blocks}</div>;
}

export function InsightsPage() {
  const { selectedMonth, refreshToken } = useAppContext();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getInsights(selectedMonth)
      .then((res) => {
        if (!active) return;
        if (res.latest) {
          setMessages([
            {
              id: `welcome-${res.latest.id}`,
              role: 'assistant',
              text: `Hello. I'm your **FinPredict AI** assistant for ${formatShortMonth(res.latest.month)}. How may I assist you today?`,
              source: res.latest.source === 'llm' ? 'groq' : 'local',
            },
          ]);
        } else {
          setMessages([
            {
              id: 'welcome-empty',
              role: 'assistant',
              text: `Hi! I'm your FinPredict AI Assistant for ${formatShortMonth(selectedMonth)}. Ask me anything about your spending, recurring bills, forecast, or ways to save.`,
              source: 'local',
            },
          ]);
        }
      })
      .catch(() => {
        if (!active) return;
        setMessages([
          {
            id: 'welcome-fallback',
            role: 'assistant',
            text: `Hi! I'm your FinPredict AI Assistant. Ask me about your ${formatShortMonth(selectedMonth)} spending, forecast, or saving tips.`,
            source: 'local',
          },
        ]);
      });
    return () => {
      active = false;
    };
  }, [selectedMonth, refreshToken]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const sendMessage = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: content,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!textOverride) setInput('');
    setSending(true);

    try {
      const historyPayload = messages.slice(-10).map((m) => ({
        role: m.role,
        content: m.text,
      }));
      const res = await api.chatWithAssistant({
        message: content,
        month: selectedMonth,
        history: historyPayload,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          actions: res.actions,
          source: res.source,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Something went wrong. Please try again.',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[540px] flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0F3D2E] to-emerald-500 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">AI Assistant</h1>
        </div>

        <button
          type="button"
          onClick={() =>
            setMessages([
              {
                id: `reset-${Date.now()}`,
                role: 'assistant',
                text: `Fresh chat started for ${formatShortMonth(selectedMonth)}. How may I assist you today?`,
                source: 'local',
              },
            ])
          }
          className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs ring-1 ring-slate-200 transition hover:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
          New Chat
        </button>
      </div>

      {/* Chat Container */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(15,61,46,0.06)] ring-1 ring-slate-900/5">
        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${msg.role === 'assistant'
                  ? 'bg-[#0F3D2E] text-emerald-300'
                  : 'bg-emerald-100 text-[#0F3D2E]'
                  }`}
              >
                {msg.role === 'assistant' ? (
                  <Bot className="h-4 w-4" />
                ) : (
                  <User className="h-4 w-4" />
                )}
              </div>

              <div className={`max-w-[88%] space-y-2.5 ${msg.role === 'user' ? 'items-end' : ''}`}>
                <div
                  className={`rounded-2xl px-4 py-3.5 text-sm leading-relaxed ${msg.role === 'user'
                    ? 'bg-gradient-to-br from-[#0F3D2E] to-[#175943] text-white shadow-sm'
                    : 'bg-white text-slate-800 shadow-[0_1px_4px_rgba(15,61,46,0.06)] ring-1 ring-slate-200/80'
                    }`}
                >
                  {renderFormattedText(msg.text, msg.role === 'user')}
                </div>
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0F3D2E] text-emerald-300">
                <Bot className="h-4 w-4" />
              </div>
              <div className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200/70">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:-0.2s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500 [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-500" />
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Quick Prompts + Input */}
        <div className="border-t border-slate-100 bg-slate-50/60 p-4">
          <div className="mb-3 flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={sending}
                onClick={() => sendMessage(prompt)}
                className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-2xs ring-1 ring-slate-200 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about spending, savings, bills, or forecast..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-800 shadow-2xs transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0F3D2E] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#175943] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
