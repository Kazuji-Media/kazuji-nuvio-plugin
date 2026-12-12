# Teste do plugin e das coleções Kazuji no Nuvio Desktop

Use este roteiro para conferir a versão do fornecedor em execução, a curadoria que chega ao Nuvio e o intervalo entre escolher uma fonte e ver o vídeo.

## Preparação no PC

Use uma sessão gráfica exclusiva, um perfil local de teste e saída de áudio nula. Anote sistema, arquitetura, versão do Nuvio, revisão dos dois projetos e configuração de TorBox. Comece com as fontes públicas. Preserve a mesma configuração nas repetições. Confira o SHA-256 do pacote e abra o cliente pelo lançador instalado. [Releases oficiais do Nuvio Desktop](https://github.com/NuvioMedia/NuvioDesktop/releases)

No repositório do plugin, execute `npm run check` e `npm test` com Node 22 ou superior. No repositório das coleções, execute `npm test`. Guarde o resultado dessas suítes junto com o da sessão no aplicativo. [Editor das coleções Kazuji](https://github.com/Kazuji-Media/kazuji-nuvio-colletions)

## Casos e critérios

| Caso | Ação | Evidência esperada |
| --- | --- | --- |
| 1. Instalação do plugin | Adicionar o [manifesto do Kazuji](https://kazuji-media.github.io/kazuji-nuvio-plugin/manifest.json) e abrir a lista de fornecedores. Identificar a revisão do código carregado no perfil. | Versão exibida, estado de cada fornecedor e SHA-256 do JavaScript em cache comparado ao arquivo publicado. Conferir o Full HD que será usado na busca. |
| 2. Coleção de direção | Importar duas coleções de ensaio com ordem e IDs conhecidos. Em uma pasta, usar uma fonte TMDB `DIRECTOR` / `MOVIE` para Steven Spielberg (pessoa 488). Abrir a pasta e conferir os títulos. | As duas coleções mantêm a ordem. A pasta contém filmes de direção, incluindo títulos de referência como *Tubarão* e *Jurassic Park*. Anotar a quantidade encontrada no dia. |
| 3. Exportação e reabertura | Incluir no documento de ensaio um campo de extensão com o inteiro `9223372036854775807`. Reexportar no Nuvio e reabrir a saída no editor. | IDs, ordem, fonte e inteiro preservados. O backup do editor reproduz os bytes do arquivo reaberto. |
| 4. Busca pública | Abrir um título da coleção e buscar fontes. Para a comparação das versões usar um título fixo, por exemplo *Big Buck Bunny* (TMDB 10378), e o mesmo fornecedor. | Identificar nome, qualidade, duração da busca, total de opções e falhas. Registrar lista vazia e prazo expirado como resultados distintos. |
| 5. Reprodução | Selecionar a mesma fonte de uma obra livre em cada versão. Observar a imagem e a posição do player, sem avançar o vídeo. Se faltar opção pública, repetir com um clipe livre conhecido, servido pelo adaptador HTTP do Kazuji em loopback. | Medir seleção até o primeiro quadro visível e confirmar imagem em movimento e avanço de pelo menos 15 segundos. Registrar versão, origem do vídeo e rota de reprodução em cada tentativa. |

## Medição e registro

Execute três pares com buscas novas, alternando a ordem A/B, B/A e A/B. Conserve o mesmo título, qualidade, filtros, computador e rede. Anote a primeira execução após abrir o aplicativo. Guarde cada tempo, a mediana e o intervalo para cada versão.

Registre o `elapsedMs` do motor, a duração da chamada ao fornecedor e o tempo até a primeira linha Kazuji visível em campos separados. Uma lista vazia deixa o tempo até a primeira linha sem medida. Para o player, guarde o instante da seleção, do primeiro quadro e da posição alcançada. No teste com clipe sem áudio, confira também o idioma exibido na lista.

Identifique se cada observação veio da interface, do runtime do Nuvio ou do controle HTTP. Registre somente versões, contagens, tempos e capturas do perfil de ensaio. Recolha apenas os campos necessários quando um erro incluir endereços de mídia ou configurações de conta.
