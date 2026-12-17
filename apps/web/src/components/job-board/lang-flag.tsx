import type { JobLang } from "@vippin/core/models/job-post";

export const LANG_LABELS: Record<JobLang, string> = {
  en: "Inglês",
  pt: "Português",
  es: "Espanhol",
  fr: "Francês",
  de: "Alemão",
};

/** Bandeira do idioma em SVG (o Windows não desenha emoji de bandeira). */
export function LangFlag({ lang, className }: { lang: JobLang; className?: string }) {
  return (
    <svg
      viewBox="0 0 30 20"
      role="img"
      aria-label={LANG_LABELS[lang]}
      className={className ?? "h-3.5 w-5 shrink-0 rounded-[3px] ring-1 ring-border"}
    >
      <title>{LANG_LABELS[lang]}</title>
      {lang === "pt" && (
        <>
          <rect width="30" height="20" fill="#009b3a" />
          <path d="M15 2.5 27 10 15 17.5 3 10z" fill="#fedf00" />
          <circle cx="15" cy="10" r="4.2" fill="#002776" />
        </>
      )}
      {lang === "en" && (
        <>
          <rect width="30" height="20" fill="#fff" />
          {[0, 2, 4, 6, 8, 10, 12].map((i) => (
            <rect key={i} y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />
          ))}
          <rect width="13" height={(7 * 20) / 13} fill="#3c3b6e" />
        </>
      )}
      {lang === "es" && (
        <>
          <rect width="30" height="20" fill="#aa151b" />
          <rect y="5" width="30" height="10" fill="#f1bf00" />
        </>
      )}
      {lang === "fr" && (
        <>
          <rect width="10" height="20" fill="#0055a4" />
          <rect x="10" width="10" height="20" fill="#fff" />
          <rect x="20" width="10" height="20" fill="#ef4135" />
        </>
      )}
      {lang === "de" && (
        <>
          <rect width="30" height="20" fill="#000" />
          <rect y="6.67" width="30" height="6.67" fill="#dd0000" />
          <rect y="13.33" width="30" height="6.67" fill="#ffce00" />
        </>
      )}
    </svg>
  );
}
