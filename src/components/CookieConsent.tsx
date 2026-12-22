import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { currentConsent, hasPrivacySignal, savedConsent, saveConsent, type Consent } from "@/lib/consent";
import { isEdit, isPreview, useC } from "@/content/ContentProvider";

/* The cookie banner. It shows until the visitor answers, and the footer's
 * "Cookie preferences" button brings it back (`open`) so they can change it.
 *
 * "Reject all" and "Accept all" look the same on purpose: consent only counts
 * when saying no is as easy as saying yes. */

const KINDS: { id: keyof Consent; label: string; text: string }[] = [
  { id: "analytics", label: "Analytics", text: "Show us which pages people visit and what they use." },
  { id: "marketing", label: "Marketing", text: "Measure our ads and show you relevant ones on other sites." },
];

type Props = { open: boolean; onClose: () => void };

export function CookieConsent({ open, onClose }: Props) {
  const [answered, setAnswered] = useState(() => savedConsent() !== null);
  // Not on the admin's canvas, where it would cover the page being edited.
  if (isPreview() || isEdit() || (answered && !open)) return null;

  const decide = (choice: Consent) => {
    saveConsent(choice);
    setAnswered(true);
    onClose();
  };
  // Keyed so reopening starts from what's saved, not from an abandoned edit.
  return <Banner key={String(open)} reopened={open} onDecide={decide} onClose={onClose} />;
}

function Banner({ reopened, onDecide, onClose }: { reopened: boolean; onDecide: (c: Consent) => void; onClose: () => void }) {
  const c = useC();
  const [choosing, setChoosing] = useState(reopened);
  const [choice, setChoice] = useState<Consent>(currentConsent);
  const card = useRef<HTMLDivElement>(null);

  // Opened from the footer: move the keyboard here, and back again afterwards.
  useEffect(() => {
    if (!reopened) return;
    const opener = document.activeElement as HTMLElement | null;
    card.current?.focus();
    return () => opener?.focus({ preventScroll: true });
  }, [reopened]);

  return (
    <div
      ref={card}
      role="dialog"
      aria-labelledby="cookie-title"
      aria-describedby="cookie-text"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (reopened && e.key === "Escape") onClose();
      }}
      className="fixed inset-x-3 bottom-3 z-[100] max-h-[calc(100dvh-96px)] animate-rise overflow-y-auto rounded-3xl border border-line-2 bg-white p-5 shadow-[0_24px_60px_-20px_rgba(16,24,40,0.35)] outline-none sm:inset-x-auto sm:bottom-5 sm:left-5 sm:w-[400px]"
    >
      {reopened && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close without changing"
          className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full text-ink-3 transition-colors hover:bg-ink/5 hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      )}

      <h2 id="cookie-title" className="pr-8 font-display text-[24px] leading-tight text-ink">
        {c("global.consent.title", "Cookies on this site")}
      </h2>
      <p id="cookie-text" className="mt-2 text-[14px] leading-relaxed text-ink-2">
        {c(
          "global.consent.body",
          "They help us see how people use it, measure our ads, and show you relevant ones elsewhere. You can change your choice anytime."
        )}
      </p>
      {hasPrivacySignal() && !savedConsent() && (
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
          Your browser asks sites not to share your data, so marketing cookies are off.
        </p>
      )}

      {choosing && (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          <li className="flex items-start justify-between gap-4 py-3">
            <Kind label="Necessary" text="Keep the site working and remember this choice." />
            <span className="shrink-0 text-[12.5px] font-medium text-ink-2">Always on</span>
          </li>
          {KINDS.map(({ id, label, text }) => (
            <li key={id}>
              <label className="relative flex cursor-pointer items-start justify-between gap-4 py-3">
                <Kind label={label} text={text} />
                <input
                  type="checkbox"
                  role="switch"
                  checked={choice[id]}
                  onChange={(e) => setChoice({ ...choice, [id]: e.target.checked })}
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-ink/50 outline-2 outline-offset-2 outline-blue transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-blue peer-checked:after:translate-x-5 peer-focus-visible:outline"
                />
              </label>
            </li>
          ))}
        </ul>
      )}
      {choosing && (
        <button type="button" onClick={() => onDecide(choice)} className="btn btn-primary mt-4 w-full px-3 py-3 text-[14px]">
          Save my choices
        </button>
      )}

      <div className={cn("grid grid-cols-2 gap-2.5", choosing ? "mt-2.5" : "mt-4")}>
        <button type="button" onClick={() => onDecide({ analytics: false, marketing: false })} className="btn btn-ghost px-3 py-3 text-[14px]">
          Reject all
        </button>
        <button type="button" onClick={() => onDecide({ analytics: true, marketing: true })} className="btn btn-ghost px-3 py-3 text-[14px]">
          Accept all
        </button>
      </div>
      {/* Nothing takes this button's place when it goes, so a double-click can't
          save choices nobody has looked at. */}
      <div className="-mb-1.5 mt-1.5 flex text-[13.5px] font-medium text-ink-2">
        {!choosing && (
          <button type="button" onClick={() => setChoosing(true)} className="px-1 py-2 underline-offset-2 transition-colors hover:text-ink hover:underline">
            Choose which cookies
          </button>
        )}
        <Link to="/privacy-policy" className="ml-auto px-1 py-2 underline-offset-2 transition-colors hover:text-ink hover:underline">
          Privacy Policy
        </Link>
      </div>
    </div>
  );
}

function Kind({ label, text }: { label: string; text: string }) {
  return (
    <span>
      <span className="block text-[14px] font-semibold text-ink">{label}</span>
      <span className="mt-0.5 block text-[13px] leading-snug text-ink-2">{text}</span>
    </span>
  );
}
