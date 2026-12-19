import type { MemberAreaMedia, MemberAreaReview } from "@vippin/core/models/member-area";

/**
 * TEMPORÁRIO: galeria e descrição de exemplo para ver a página localmente
 * antes do backend (upload e tabela das mídias). Só vale em desenvolvimento;
 * sai junto com `public/mock/member-area` quando o backend entrar.
 */
const MOCK_MEDIA: MemberAreaMedia[] = [
  { id: "mock-video-1", kind: "video", src: "/mock/member-area/video-1.mp4", posterSrc: "/mock/member-area/video-1-poster.jpg", alt: "Vídeo de apresentação da comunidade" },
  { id: "mock-image-1", kind: "image", src: "/mock/member-area/image-1.jpg", alt: "Exemplo 1" },
  { id: "mock-image-2", kind: "image", src: "/mock/member-area/image-2.jpg", alt: "Exemplo 2" },
  { id: "mock-image-3", kind: "image", src: "/mock/member-area/image-3.jpg", alt: "Exemplo 3" },
  { id: "mock-image-4", kind: "image", src: "/mock/member-area/image-4.jpg", alt: "Exemplo 4" },
];

const MOCK_DESCRIPTION = `Uma comunidade para editores de vídeo que querem viver de edição.

O que você recebe aqui dentro:
- Aulas curtas, direto ao ponto, para usar no mesmo dia
- Lives semanais para tirar dúvidas e revisar trabalhos
- Vagas de edição revisadas todos os dias
- Canal de feedback com outros editores

Toda semana entra conteúdo novo. Cancele quando quiser.`;

const useMock = process.env.NODE_ENV === "development";

export function getMemberAreaGalleryMock(): MemberAreaMedia[] {
  return useMock ? MOCK_MEDIA : [];
}

export function getMemberAreaDescriptionMock(description: string | null | undefined): string | null {
  const text = description?.trim() || null;
  return useMock ? (text && text.length > 80 ? text : MOCK_DESCRIPTION) : text;
}

/**
 * TEMPORÁRIO (só em dev): prévia do checkout completo, com Pix Automático
 * ligado e plano anual com 30% de desconto quando o plano não tem anual.
 * O servidor continua com as regras reais: pagar no anual ou no Pix pela
 * prévia é recusado enquanto o plano não tiver anual e a flag estiver desligada.
 */
export function previewPixEnabled(real: boolean): boolean {
  return useMock || real;
}

export function previewAnnualCents(monthlyCents: number, annualCents: number | null): number | null {
  if (annualCents !== null || !useMock) return annualCents;
  return Math.round((monthlyCents * 12 * 0.7) / 100) * 100;
}

const DAY = 24 * 60 * 60 * 1000;

const MOCK_REVIEWS: MemberAreaReview[] = [
  {
    id: "mock-review-1",
    rating: 5,
    text: "Entrei sem saber cobrar pelos meus vídeos e em dois meses fechei três clientes fixos. As lives de revisão mudaram meu jeito de editar: o pessoal aponta exatamente o que prende ou perde a atenção. Além disso, as vagas que aparecem todo dia já me renderam um trabalho com um canal grande.",
    createdAt: new Date(Date.now() - 22 * DAY),
    memberForDays: 34,
    stillMember: true,
    author: { id: "mock-user-1", name: "Kelvin Vieira" },
  },
  {
    id: "mock-review-2",
    rating: 5,
    text: "Conteúdo direto ao ponto e uma galera que realmente se ajuda. O que mais vale é o feedback nos trabalhos: em uma semana corrigi vícios de ritmo que eu tinha havia anos.",
    createdAt: new Date(Date.now() - 22 * DAY),
    memberForDays: 28,
    stillMember: true,
    author: { id: "mock-user-2", name: "Kaik Carvalho" },
  },
  {
    id: "mock-review-3",
    rating: 4,
    text: "Muito bom para quem está começando a pegar clientes. Queria mais aulas de motion, mas o que tem já paga a assinatura.",
    createdAt: new Date(Date.now() - 45 * DAY),
    memberForDays: 60,
    stillMember: false,
    author: { id: "mock-user-3", name: "Brenda Lima" },
  },
];

export function getMemberAreaReviewsMock(): MemberAreaReview[] {
  return useMock ? MOCK_REVIEWS : [];
}
