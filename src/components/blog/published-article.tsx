import type { JSXChildren } from "@qwik.dev/core";
import type { ReadingLook } from "../../utils/design/published";

interface PublishedArticleProps {
  look: ReadingLook;
  title: string;
  date: string;
  author: string | null;
  summary: string | null;
  content: string;
  children?: JSXChildren;
}

/**
 * A published piece as its readers see it. One that brought a design opens in
 * its own title; the others open in the reading page's. The content has been
 * sanitized by the server (published.ts:sanitizeHtml).
 */
export const PublishedArticle = ({
  look,
  title,
  date,
  author,
  summary,
  content,
  children,
}: PublishedArticleProps) => (
  <article>
    {look.fonts && <link rel="stylesheet" href={look.fonts} />}
    <style dangerouslySetInnerHTML={look.css} />
    {look.designed ? (
      <>
        <p class="twyne-reading-line">
          {date}
          {author && !look.signed ? ` · ${author}` : ""}
        </p>
        {!look.titled && <h1 class="twyne-reading-title">{title}</h1>}
      </>
    ) : (
      <>
        <p
          class="text-[10px] tracking-[0.2em] uppercase text-[var(--color-ink-muted)]"
          style="font-family: var(--font-typewriter);"
        >
          {date}
          {author ? ` · ${author}` : ""}
        </p>
        <h1
          class="mt-2 text-4xl text-[var(--color-ink)]"
          style="font-family: var(--font-display); font-weight: 700; letter-spacing: -0.01em;"
        >
          {title}
        </h1>
        {summary && (
          <p
            class="mt-3 text-base text-[var(--color-ink-light)] italic leading-relaxed"
            style="font-family: var(--font-serif);"
          >
            {summary}
          </p>
        )}
      </>
    )}
    <div
      class={["twyne-blog-prose", !look.designed && "mt-8"]}
      dangerouslySetInnerHTML={content}
    />
    {children}
  </article>
);
