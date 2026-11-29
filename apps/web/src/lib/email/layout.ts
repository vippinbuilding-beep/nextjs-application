import "server-only";

/**
 * Layout único dos e-mails transacionais. HTML de e-mail não é o app: tabelas
 * e estilos inline (Gmail/Outlook ignoram <style> e variáveis CSS), então as
 * cores do "Espectro 2" vão fixas aqui — amarelo só no botão da ação principal,
 * tinta no texto, fundo neutro e a aurora numa faixa fina no topo do card.
 * A única imagem é a logo (public/icons/icon-192.png via NEXT_PUBLIC_SITE_URL);
 * o nome "Vippin" vai em texto ao lado, para quando o cliente bloqueia imagens.
 */

const INK = "#16161d";
const MUTED = "#5b5b66";
const BACKGROUND = "#f2f2f7";
const SURFACE = "#ffffff";
const PRIMARY = "#ffe502";
// Aurora do app (--aurora em packages/ui/src/styles/globals.css). Onde o
// cliente não desenha gradiente (Outlook desktop), fica a cor do meio.
const AURORA = "linear-gradient(120deg, #8b5cf6, #ec4899, #fb923c)";
const AURORA_FALLBACK = "#ec4899";
// PNG pequeno (4 KB) do public/; JPG da logo do site pesa 130 KB.
const LOGO_PATH = "/icons/icon-192.png";
const FONT = "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export interface EmailContent {
  /** Assunto e título do corpo. */
  title: string;
  /** Parágrafos já em texto puro (são escapados aqui). */
  paragraphs: string[];
  cta?: { label: string; url: string };
  /** Linha pequena abaixo do botão (prazo, observação). */
  note?: string;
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
          <tr><td height="6" style="height:6px;line-height:6px;font-size:0;background-color:${AURORA_FALLBACK};background-image:${AURORA};">&nbsp;</td></tr>
          <tr><td style="padding:28px 28px 32px;">
            <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;font-weight:600;color:${INK};">${title}</h1>
            ${paragraphs}
            ${cta}
            ${note}
          </td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:20px 8px 0;font-size:12px;line-height:1.5;color:${MUTED};">
        Você recebeu este e-mail porque tem uma conta no Vippin e este aviso é sobre um pedido,
        pagamento ou pergunta seu. Não mandamos propaganda por aqui.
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
    ...(content.note ? [content.note, ""] : []),
    "—",
    "Vippin. Você recebeu este e-mail porque tem uma conta no Vippin.",
  ].join("\n");

  return { subject: content.title, html, text };
}
