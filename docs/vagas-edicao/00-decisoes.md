# 00. Decisões

| ID | Tema | Status | Resposta |
|----|------|--------|----------|
| D1 | Base técnica | **Fechada** | O SME Vagas é só referência. Construímos aqui dentro com as mesmas ideias e o ferramental da Vippin. Scraping pelo **Apify**; IA pela **OpenRouter**. |
| D2 | Quem liga a página | **Fechada** | Só o admin, pelo `apps/dashboard`, enquanto o recurso está em teste. O criador não tem chave. |
| D3 | Quem vê | **Fechada** | Todo membro com acesso ativo à área (e o dono). Sem filtro por plano. |
| D4 | Curadoria do criador | **Fechada** | Fora do MVP. Feed igual para todas as áreas. |
| D5 | Fontes | **Fechada** | Apify para LinkedIn, Indeed, X e **Reddit** (com a configuração contra timeout de 02); YT Jobs e Himalayas por API pública. **Discord adiado** (estudo em `futuro-discord.md`). |
| D6 | Modelo na OpenRouter | **Fechada** | Claude Haiku 5.5. Cabe com folga: ~US$0,55/mês pela conta do PR 3. Fica em `JOBS_TRIAGE_MODEL`, então dá para trocar sem deploy de código se a qualidade ou o preço mudarem. |
| D7 | Termos das fontes | **Registrada** | LinkedIn e Indeed proíbem scraping nos termos de uso, e o acesso às vagas vai ser pago. O time escolheu seguir pelo Apify. Para reduzir o risco: guardar só o necessário, mostrar título e resumo reescritos pela IA e mandar o "Aplicar" para a vaga original. |
| D8 | Quando uma vaga fecha | **Proposta** | Ver "Abertura" em 01. As listagens completas (YT Jobs, Himalayas) fecham quando somem; as buscas por janela (LinkedIn, Indeed, X, Reddit) ficam abertas por um prazo a partir da data do post. |
| D9 | Plano da Vercel | **Conferir** | O cron do projeto é diário ("Hobby-compatible"). O desenho funciona com **um** cron por dia: o trabalho seguinte é disparado pelos webhooks do Apify. Se a coleta crescer, o Pro permite crons mais frequentes. |
