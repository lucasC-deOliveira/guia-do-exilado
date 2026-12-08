<p align="center"><img src=".github/imagens/banner.webp" alt="Guia do Exilado" width="820"></p>

<p align="center">Ferramenta gratuita para quem joga <b>Path of Exile 2</b>, em português e inglês.</p>

<p align="center"><b><a href="https://github.com/lucasC-deOliveira/guia-do-exilado/releases/latest">Baixar a última versão</a></b> &middot; <a href="https://github.com/lucasC-deOliveira/guia-do-exilado/issues">Problemas e sugestões</a></p>

<p align="center"><img src=".github/imagens/campanha.jpg" alt="Aba Campanha do Guia do Exilado" width="900"></p>


> Na primeira vez, o Windows pode avisar "aplicativo não reconhecido". Clique em **Mais informações → Executar assim mesmo**. Isso acontece porque o aplicativo ainda não tem certificado de assinatura.

## O que mudou neste fork

Este fork parte do Guia do Exilado de Zahduk e colaboradores. [Projeto original](https://github.com/zahduk/guia-do-exilado) · [Créditos e licenças](NOTICE.md)

- **Minhas builds** guarda o estado atual e um guia alvo por personagem. O app detecta o personagem pelo log do jogo e permite selecioná-lo manualmente. O estado atual e os guias do Path of Building 2 (PoB2) podem ser importados por arquivo XML, código ou link.
- **Guias do Mobalytics** podem ser importados por link, com as variantes disponíveis para seleção no app. A variante escolhida pode ser exportada para o PoB2 com árvore, gemas e equipamentos do guia. As builds podem ser abertas no PoB2 ou copiadas como código de importação.
- **Upgrader** compara o equipamento atual com o guia, indica próximos passos e permite buscar itens do alvo no mercado. **Comparar item** usa o estado atual para medir o impacto do item e o guia para mostrar a proximidade com o objetivo.
- **Regex → Build alvo** gera buscas para um item ou para todo o equipamento do guia, com uma expressão por item. Você pode escolher os mods incluídos e editar seus valores mínimos. O gerador preenche o mínimo quando o guia fornece um valor inteiro compatível. Os filtros de atributo das bases também entram na expressão gerada.
- **Distribuição** usa o repositório deste fork para releases e atualizações. O painel de apoio e a integração de status da Twitch do projeto original foram removidos.

## Pra que serve?

- **Campanha:** passo a passo dos atos que avança sozinho, com cronômetro, tempos por ato e bônus permanentes de cada área.
- **HUD:** o passo atual por cima do jogo, com dicas do vendedor e recompensas de chefes.
- **Layouts das áreas (Alt+L):** o mapa da área atual por cima do jogo.
- **Price check (Ctrl+D):** anúncios do trade com os filtros já montados.
- **Comparar item (Ctrl+Shift+C):** diz se o item melhora a sua build do Path of Building 2.
- **Upgrader:** procura no trade itens que melhoram a sua build.
- **Regex (F6):** buscas prontas para vendedor e baú (itens, waystones, tablets, relics e bases), com favoritas e salvas.
- **Mapas:** marca as waystones perigosas ou boas para farm.
- **Filtro de itens:** ajusta e atualiza o seu filtro sem sair do app.
- **Preços no baú (F7):** valor do poe.ninja em cima de cada espaço.
- **Árvore da build (Alt+T):** mostra por cima do jogo o que pegar, manter e tirar.
- **Gemas e runas (Alt+R):** grupos de gemas da build e recompensas das runas.
- **Instill:** as passivas que dá para fazer com suas emoções.
- **Craft:** simulador para testar currencies, essences e omens sem gastar nada (BETA).
- **Guias e Builds:** guias curtos e builds de criadores.
- **Economia:** preços do poe.ninja.
- **Ferramentas:** macros de chat (F3), esconderijo (F5), alarmes, notas e trocas.

## Telas

<table>
  <tr>
    <td width="50%"><img src=".github/imagens/price-check.jpg" alt="Price check (Ctrl+D)"><p align="center">Price check (Ctrl+D)</p></td>
    <td width="50%"><img src=".github/imagens/upgrader.jpg" alt="Upgrader"><p align="center">Upgrader</p></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/imagens/regex-mapas.jpg" alt="Regex de mapas"><p align="center">Regex de mapas</p></td>
    <td width="50%"><img src=".github/imagens/guias.jpg" alt="Guias"><p align="center">Guias</p></td>
  </tr>
</table>

## FAQ

**Vai lagar o jogo?** Não. Quase não usa processador.

**Corro risco de ban?** O mesmo de qualquer overlay: uma ação por tecla, sem ler a tela e sem mexer na memória do jogo. Detalhes em [SEGURANCA.md](docs/SEGURANCA.md) e [PRIVACIDADE.md](docs/PRIVACIDADE.md).

**Vai ter para o PoE 1?** Sim, mas por enquanto o foco é o PoE 2.

## Para desenvolvedores

Requisitos: Node.js 22+.

    npm install
    npm run dev     # app com recarga
    npm run dist    # gera instalador e portátil em release/

## Licença

MIT ([LICENSE](LICENSE)). Licenças de terceiros: [NOTICE.md](NOTICE.md).
Path of Exile é marca da Grinding Gear Games; este projeto não é afiliado à GGG.

---

## English

Free companion app for **Path of Exile 2**, in English and Portuguese.

**[Download the latest version](https://github.com/lucasC-deOliveira/guia-do-exilado/releases/latest)** · [Issues and suggestions](https://github.com/lucasC-deOliveira/guia-do-exilado/issues)

### What changed in this fork

This fork builds on Guia do Exilado by Zahduk and contributors. [Original project](https://github.com/zahduk/guia-do-exilado) · [Credits and licenses](NOTICE.md)

- **My Builds** stores the current build and one target guide per character. Character selection can follow the game log or be set manually. PoB2 builds can be imported from an XML file, code, or link.
- **Mobalytics guides** import from a link and let you pick a variant in the app. The selected variant can be exported to PoB2 with its tree, gems, and gear. Builds can be opened in PoB2 or copied as import codes.
- **Upgrader and Compare Item** use the current build to assess upgrades and the target guide to identify gear gaps, suggest next steps, and search trade for target items.
- **Regex → Target build** generates one search per item for the selected item or the entire guide. You can choose which modifiers to include and edit their minimums. Compatible whole-number values from the guide prefill the minimum. Base attribute filters also apply to the generated expression.
- **Distribution** uses this fork's releases and update feed. The original support panel and Twitch status integration were removed.

### Features

- **Campaign:** step-by-step acts that advance as you play, with timer, per-act times and each area's permanent bonuses.
- **HUD:** the current step over the game, with vendor tips and boss rewards.
- **Area layouts (Alt+L):** the current area's map over the game.
- **Price check (Ctrl+D):** trade listings with the filters already set.
- **Compare item (Ctrl+Shift+C):** tells whether an item upgrades your Path of Building 2 build.
- **Upgrader:** searches the trade for items that upgrade your build.
- **Regex (F6):** ready-made vendor and stash searches (items, waystones, tablets, relics and bases), with favourites and saved ones.
- **Maps:** flags dangerous or good-to-farm waystones.
- **Item filter:** tweaks and updates your filter without leaving the app.
- **Stash prices (F7):** poe.ninja value over each slot.
- **Build tree (Alt+T):** shows over the game what to take, keep and remove.
- **Gems and runes (Alt+R):** your build's gem groups and rune rewards.
- **Instill:** the passives your emotions can buy.
- **Craft:** simulator to try currencies, essences and omens for free (BETA).
- **Guides and Builds:** short guides and creators' builds.
- **Economy:** poe.ninja prices.
- **Tools:** chat macros (F3), hideout (F5), alarms, notes and trades.

Follows GGG's rules: one action per key, no screen reading, no memory access.


MIT license.
