import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { privileged } from "@space/privileged";

const falha = (erro: string) => ({ ok: false, estado: null, erro });

export const Actions = {
  /** Repassa uma operação do painel ao MultBot e devolve o estado atual dele, em JSON. */
  multbot: defineAction({
    request: z.object({ op: z.string().max(40), args: z.string().max(60_000) }),
    response: z.object({ ok: z.boolean(), estado: z.string().nullable(), erro: z.string().nullable() }),
    privileged: [privileged.acessoLocal],
    async handler(ctx, { op, args }) {
      // Este painel controla um WhatsApp inteiro: quem recebeu o Espaço compartilhado não entra.
      if (ctx.viewer && !ctx.viewer.isOwner) return falha("Só o dono deste Espaço pode usar o painel.");
      const { endereco, chave } = await ctx.executePrivileged(privileged.acessoLocal, {});
      if (!chave) return falha("O MultBot ainda não foi instalado nesta máquina. Peça ao Muse para seguir o AGENTS.md do projeto.");
      let resposta: Response;
      try {
        resposta = await fetch(`${endereco}/api/agente/painel`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-multbot-chave": chave },
          body: `{"op":${JSON.stringify(op)},"args":${args}}`,
          signal: AbortSignal.timeout(60_000),
        });
      } catch {
        return falha("O MultBot está desligado. O gancho o religa em alguns segundos; se não voltar, peça ao Muse: multbot reiniciar.");
      }
      const texto = await resposta.text();
      if (resposta.ok) return { ok: true, estado: texto, erro: null };
      try {
        return falha(String((JSON.parse(texto) as { error?: unknown }).error ?? "O MultBot recusou o pedido."));
      } catch {
        return falha("O MultBot respondeu algo inesperado.");
      }
    },
  }),
} satisfies ActionsModule;
