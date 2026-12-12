# Performance e padrões de execução

## Melhorias desta revisão

O motor usa um único grupo de workers para carregar manifestos e consultar streams. `sourceConcurrency: 8` limita o conjunto das duas etapas no servidor e no plugin JS. O bridge nativo do Nuvio Desktop pode ignorar cancelamento: um fetch já iniciado continua ocupando o slot físico, mesmo após o timeout lógico. Com quatro workers, os primeiros fetches pendentes impediram uma fonte saudável no fim da fila de iniciar antes do prazo. Concorrência 8 permite que todos os oito fornecedores HTTP padrão comecem; preferências salvas de concorrência continuam prevalecendo. TMDB continua em paralelo. Toda busca de streams continua aguardando a decisão do filtro etário.

O cache de JSON passa a usar recência de acesso (LRU), com até 256 entradas por motor e descarte de expiradas. Mantém os TTLs existentes e não guarda respostas de streams. No servidor, o motor vive entre buscas. No adaptador Nuvio, um motor é criado por execução: não há promessa de cache entre fornecedores ou chamadas, nem deduplicação de consultas simultâneas entre agregações.

O timeout de cada requisição, inclusive sondagens de vídeo, é limitado ao tempo restante da busca. Os padrões do plugin JS são 8 s por requisição e 12 s de seleção, para acomodar os vários segundos observados no bridge; valores configurados explicitamente prevalecem. No Node, os padrões são 2,2 s e 6,5 s. DNS também entra no prazo Node e aceita cancelamento; a consulta do sistema operacional pode continuar internamente, mas seu resultado tardio não abre uma conexão. A validação de IP e o DNS pinning permanecem ativos.

No Nuvio, pedidos que vencem ou são cancelados enquanto aguardam na fila são removidos antes de iniciar `fetch`. Um fetch nativo já iniciado continua sujeito às limitações do aplicativo, descritas em [NUVIO.md](NUVIO.md).

Os padrões TorBox de 12 segundos e janela de 2,5 segundos só são aplicados quando a chave passa pela validação local de formato. Isso não verifica a conta remotamente. Valores explícitos continuam prevalecendo; chaves não textuais, com espaços internos ou Unicode malformado mantêm as fontes públicas e os prazos normais.

## Referências examinadas

- [AIOStreams — configuração](https://github.com/Viren070/AIOStreams/blob/main/packages/docs/content/docs/configuration/options.mdx): timeout por addon, processamento por lote e estratégias de busca. A aplicação aqui é controlar o trabalho concorrente e respeitar o orçamento restante, preservando filtros e preferências existentes.
- [AIOStreams — caches](https://aiostreams.org/configuration/environment-variables/): TTLs e limites de tamanho. A aplicação aqui é melhorar a retenção de metadados consultados com frequência dentro do limite existente. Não copiamos cache de reprodução: links assinados e resultados parciais precisam de políticas próprias.
- [ArabibZ — providers Nuvio](https://github.com/ArabibZ/nuvio-providers): recomenda concorrência controlada, preferência de áudio e preservação de opções salvas. O Kazuji preserva seus filtros de áudio e torna a fila cancelável; a concorrência sugerida por um scraper específico não é transplantada para um agregador de múltiplas fontes.

## Verificação e limites

Os testes verificam limite combinado de concorrência, recência e expiração do cache, isolamento das chaves de cache por URL, gate etário, orçamento de sondagem, fila cancelada e DNS tardio. Testes do motor usam tempo virtual para não confundir contenção de CPU do host com throughput da fonte. Os testes HTTP continuam usando servidores e sockets locais reais; o teste de integração de tamanho usa mínimo de Mbps zero para testar o contrato de metadados independentemente da carga da máquina.

Não há medição de ganho percentual em rede real nem validação de reprodução em aparelho/conta TorBox nesta revisão. Os ganhos comprovados são estruturais: menos trabalho após cancelamento, limite efetivo de concorrência e retenção de cache por uso. Nenhum prazo do JavaScript garante o tempo total que o Nuvio leva para entregar os resultados.
