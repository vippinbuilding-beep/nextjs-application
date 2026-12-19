import "server-only";

/**
 * Layout único dos e-mails transacionais. HTML de e-mail não é o app: tabelas
 * e estilos inline (Gmail/Outlook ignoram <style> e variáveis CSS), então as
 * cores do "Espectro 2" vão fixas aqui — amarelo só no botão da ação principal,
 * tinta no texto, fundo neutro e a aurora numa faixa fina no topo do card.
 * A única imagem é a logo (public/icons/icon-192.png via NEXT_PUBLIC_SITE_URL);
 * o nome "Vippin" vai em texto ao lado, para quando o cliente bloqueia imagens.
 */

const INK = "#161616";
const MUTED = "#5c5c5c";
const BACKGROUND = "#f6f6f6";
const SURFACE = "#ffffff";
const PRIMARY = "#ffe502";
const BORDER = "#e4e4e4";
// Faixa fina no topo do card: a aurora do app virou cinza (sem roxo/rosa,
// pedido de 19/12/2026; tests/unit/no-purple-pink.test.ts).
const STRIPE = "#d4d4d4";
// PNG pequeno (4 KB) do public/; JPG da logo do site pesa 130 KB.
const LOGO_PATH = "/icons/icon-192.png";
const FONT = "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const DEFAULT_FOOTER =
  "Você recebeu este e-mail porque tem uma conta no Vippin e este aviso é sobre um pedido, pagamento ou pergunta seu. Não mandamos propaganda por aqui.";

export interface EmailContent {
  /** Assunto e título do corpo. */
  title: string;
  /** Parágrafos já em texto puro (são escapados aqui). */
  paragraphs: string[];
  cta?: { label: string; url: string };
  /** Linha pequena abaixo do botão (prazo, observação). */
  note?: string;
  /** Links secundários abaixo do botão (ex.: "Adicionar à agenda"). */
  links?: { label: string; items: { label: string; url: string }[] };
  /** Troca o rodapé padrão (por que recebeu + como parar de receber). */
  footer?: { text: string; link?: { label: string; url: string } };
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function logoUrl(): string | null {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  return base ? `${base}${LOGO_PATH}` : null;
}

export function renderEmail(content: EmailContent): RenderedEmail {
  const title = escapeHtml(content.title);
  const preheader = escapeHtml(content.paragraphs[0] ?? content.title).slice(0, 140);

  const paragraphs = content.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${INK};">${escapeHtml(p)}</p>`
    )
    .join("");

  const cta = content.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 8px;">
        <tr><td style="border-radius:999px;background:${PRIMARY};">
          <a href="${escapeHtml(content.cta.url)}" target="_blank"
             style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:600;color:${INK};text-decoration:none;border-radius:999px;">
            ${escapeHtml(content.cta.label)}
          </a>
        </td></tr>
      </table>`
    : "";

  // Logo + nome escrito: se o cliente bloquear imagens, o "Vippin" continua lá
  // (por isso o alt fica vazio, para não ler o nome duas vezes).
  const logo = logoUrl();
  const header = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
      ${
        logo
          ? `<td style="padding-right:10px;vertical-align:middle;"><img src="${escapeHtml(logo)}" width="36" height="36" alt="" style="display:block;width:36px;height:36px;border:0;border-radius:10px;"></td>`
          : ""
      }
      <td style="vertical-align:middle;font-size:20px;font-weight:600;letter-spacing:-0.01em;color:${INK};">Vippin</td>
    </tr></table>`;

  const links = content.links?.items.length
    ? `<p style="margin:20px 0 8px;font-size:14px;line-height:1.5;color:${MUTED};">${escapeHtml(content.links.label)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        ${content.links.items
          .map(
            (item) => `<td style="padding:0 8px 8px 0;"><a href="${escapeHtml(item.url)}" target="_blank"
              style="display:inline-block;padding:8px 16px;font-family:${FONT};font-size:14px;font-weight:500;color:${INK};text-decoration:none;border:1px solid ${BORDER};border-radius:999px;">${escapeHtml(item.label)}</a></td>`
          )
          .join("")}
      </tr></table>`
    : "";

  const footerText = content.footer?.text ?? DEFAULT_FOOTER;
  const footerLink = content.footer?.link
    ? ` <a href="${escapeHtml(content.footer.link.url)}" target="_blank" style="color:${MUTED};text-decoration:underline;">${escapeHtml(content.footer.link.label)}</a>`
    : "";

  const note = content.note
    ? `<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:${MUTED};">${escapeHtml(content.note)}</p>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:${BACKGROUND};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BACKGROUND};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
      <tr><td style="padding:0 8px 20px;">${header}</td></tr>
      <tr><td>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${SURFACE};border-radius:24px;overflow:hidden;border-collapse:separate;">
          <tr><td height="6" style="height:6px;line-height:6px;font-size:0;background-color:${STRIPE};">&nbsp;</td></tr>
          <tr><td style="padding:28px 28px 32px;">
            <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;font-weight:600;color:${INK};">${title}</h1>
            ${paragraphs}
            ${cta}
            ${links}
            ${note}
          </td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:20px 8px 0;font-size:12px;line-height:1.5;color:${MUTED};">
        ${escapeHtml(footerText)}${footerLink}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = [
    content.title,
    "",
    ...content.paragraphs.flatMap((p) => [p, ""]),
    ...(content.cta ? [`${content.cta.label}: ${content.cta.url}`, ""] : []),
    ...(content.links?.items.length
      ? [content.links.label, ...content.links.items.map((item) => `${item.label}: ${item.url}`), ""]
      : []),
    ...(content.note ? [content.note, ""] : []),
    "—",
    `Vippin. ${footerText}`,
    ...(content.footer?.link ? [`${content.footer.link.label}: ${content.footer.link.url}`] : []),
  ].join("\n");

  return { subject: content.title, html, text };
}
