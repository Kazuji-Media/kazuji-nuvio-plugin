# PR #14 follow-up · 12/12/2026

## Correções verificadas no commit cfde4ea

- O fallback numérico de TMDB agora exige o contrato observado do King VOD (`org.kingvod.node`, host oficial do add-on, prefixo `tt`) e só se aplica a filmes. A tentativa numérica ocorre quando o ID IMDb não está disponível, ou depois de uma consulta IMDb vazia/falha. Episódios mantêm `tt{id}:{temporada}:{episódio}` ou `tmdb:{id}:{temporada}:{episódio}` conforme o prefixo anunciado.
- O plugin JS voltou à concorrência padrão 8, igual ao agregador Node. O bridge do Nuvio pode manter um fetch nativo ativo após timeout; quatro workers deixavam uma fonte tardia sem chance de iniciar. Os prazos JS de 12 s e 8 s permanecem por causa dos 7,5 s observados no bridge. Valores salvos explicitamente continuam vencendo os padrões.
- O ajuste de leitura de `Response` e a política de qualidade foram mantidos. Naquele commit, Qualidade desconhecida estava desabilitada por padrão. Não há TorBox implícito.

## Cobertura de fontes

Revisei os contratos Stremio públicos e as respostas HTTP do parecer para a lista embutida. No ensaio público anterior, Frost, King VOD, Mico e Nexus responderam; BsCine recusou com 401; Pop Play, Zeus e UnioFlix falharam na resolução. Em Jurassic Park, King VOD tinha um URL HTTP sem resolução declarada, enquanto Mico e Nexus só retornaram entradas sem URL HTTP direta elegível. Para Sintel não apareceu stream HTTP elegível e, para The Last of Us S01E01, os contratos numéricos consultados não retornaram fonte elegível. A documentação da fonte e os dados por resposta ficam no parecer original, fora deste commit.

Considerei integrar um catálogo público de filmes abertos. A busca do Internet Archive expõe `licenseurl` como metadado do item, mas essa declaração não confirma por si só os direitos de cada arquivo nem oferece um contrato de reprodução da fonte que garanta a qualidade anunciada. A página oficial de filmes da Blender documenta obras e licenças individuais, mas não fornece um catálogo de busca HTTP reutilizável para o Kazuji. Não adicionei uma dependência de um novo serviço nem publiquei links fixos para os títulos de ensaio. Essa lacuna de cobertura segue aberta e exige uma fonte com contrato, direitos e resolução verificáveis para a classe de conteúdo pretendida.

- [Internet Archive · Item Metadata API](https://archive.org/developers/md-read.html)
- [Internet Archive · busca por metadados](https://archive.org/advancedsearch.php)
- [Blender Studio · filmes oficiais](https://studio.blender.org/films/)
- [Sintel · declaração oficial CC BY 3.0](https://durian.blender.org/sharing/)
- [Blender · downloads de demonstração](https://download.blender.org/demo/movies/)

## Execuções e resultado

Builds gerados localmente após as mudanças. SHA-256 do manifesto combinado: `9f9f255f8904957027e1654cfdaed30aa2d0f2c3a22be20ed55926c72619a950`. Bundles padrão:

| Perfil | SHA-256 |
| --- | --- |
| 4K | `e1fbab05fc3e6cc0bf20cba4f484faadbf67a8410b46db0e9d96e8dc576c7df4` |
| Full HD | `0acb7c2399faab75ce02d9cee22358f48159818fdcac3a60e56f475cf86015f9` |
| HD | `b1f3778e7cb560025d5769f713582144947c39ebb0dbf0a14ec1b26e12b0d16b` |
| SD | `406eb0b926735a954434740a64951767ad85d636c821d6a24921879aba58aebe` |

Executei cada um dos quatro bundles gerados como plugin JS em Node, sem chave TMDB nem TorBox, com as oito fontes HTTP padrão. Os quatro resultados continuaram vazios; `candidates` permaneceu zero. Tempos por perfil:

| Título e ID passado ao plugin | 4K | Full HD | HD | SD |
| --- | ---: | ---: | ---: | ---: |
| Jurassic Park · TMDB `329` | 2,77 s | 0,46 s | 0,46 s | 0,47 s |
| Sintel · IMDb `tt1727587` | 1,08 s | 0,75 s | 1,60 s | 1,24 s |
| The Last of Us S01E01 · IMDb `tt3581920` | 1,61 s | 0,50 s | 0,50 s | 1,09 s |

Esses são resultados do Node com Fetch real, separados do controle HTTP e do JS nativo do Desktop. `sources` conta respostas de stream processadas, inclusive vazias; não significa que um link passou pelos filtros. O teste de escalonamento simulado faz cinco bridges ignorarem cancelamento, confirma que Nexus, no fim da fila, ainda pode iniciar e devolver uma fonte 720p antes do prazo, e verifica que `sourceConcurrency: 2` salvo explicitamente continua ativo.

O Desktop foi iniciado com XDG isolado e áudio ALSA nulo em Xvfb local. A janela permaneceu em 10×10, a captura mostrou somente a tela preta, e o processo JRE caiu com `SIGSEGV` em `libc.so.6`. Portanto não houve instalação do manifesto, Search → Play, verificação de hash em cache Desktop nem reprodução/quadro/avanço nesta execução. Nenhuma evidência anterior ou perfil da casa foi alterado. Esta verificação precisa ser repetida em um runtime Desktop funcional.

## Verificações locais

- `npm run check` passou: os manifestos e todos os bundles gerados correspondem ao código-fonte.
- `npm test` passou: 89/89 testes.
- `git diff --check` passou.
