import { useEffect, useRef, useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";
import { moviesApi } from "@/api/movies";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Movie } from "@/types";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type MovieChatProps = {
  movie: Movie;
};

export default function MovieChat({ movie }: MovieChatProps) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content: `Hi! Ask me anything about ${movie.name}.`,
    },
  ]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages([
      {
        role: "assistant",
        content: `Hi! Ask me anything about ${movie.name}.`,
      },
    ]);
  }, [movie._id, movie.name]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, sending]);

  const sendMessage = async () => {
    const text = message.trim();
    if (!text || sending) return;

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: text },
    ];
    setMessages(nextMessages);
    setMessage("");
    setSending(true);

    try {
      const history = messages.filter((item) => item.role === "user" || item.role === "assistant");
      const { reply } = await moviesApi.chat(movie._id, text, history);
      setMessages([...nextMessages, { role: "assistant", content: reply }]);
    } catch {
      setMessages([
        ...nextMessages,
        { role: "assistant", content: "Sorry, the AI assistant is temporarily unavailable. Please try again later." },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {open && (
        <aside
          className="fixed bottom-24 right-4 z-50 flex h-130 max-h-[calc(100vh-8rem)] w-[calc(100vw-2rem)] max-w-95 flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl shadow-black/50 sm:right-6"
          aria-label={`AI chat for ${movie.name}`}
        >
          <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-300/10 text-amber-300">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-100">
                  Ask about {movie.name}
                </p>
                <p className="text-xs text-slate-500">AI movie assistant</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="focus-ring rounded-full p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              aria-label="Close chat"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((item, index) => (
              <div
                key={`${item.role}-${index}`}
                className={`flex ${item.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-5 ${
                    item.role === "user"
                      ? "rounded-br-md bg-amber-300 text-slate-950"
                      : "rounded-bl-md border border-slate-800 bg-slate-900 text-slate-200"
                  }`}
                >
                  {item.content}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-bl-md border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-400">
                  Thinking...
                </div>
              </div>
            )}
          </div>

          <form
            className="flex items-end gap-2 border-t border-slate-800 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void sendMessage();
            }}
          >
            <Textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Ask about this title..."
              className="min-h-10 max-h-24 resize-none bg-slate-900 text-sm text-slate-100"
              rows={1}
              maxLength={2000}
              disabled={sending}
            />
            <Button
              type="submit"
              size="icon"
              className="shrink-0"
              disabled={sending || !message.trim()}
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </aside>
      )}

      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="fixed bottom-6 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full border border-amber-300/40 bg-amber-300 text-slate-950 shadow-xl shadow-black/40 transition-transform hover:scale-105 sm:right-6"
        aria-label={open ? "Close AI chat" : `Open AI chat for ${movie.name}`}
        aria-expanded={open}
      >
        {open ? <X className="h-5 w-5" /> : <Bot className="h-6 w-6" />}
      </button>
    </>
  );
}
