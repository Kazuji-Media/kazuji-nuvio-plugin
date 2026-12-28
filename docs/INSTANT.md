# Kazuji Instant no celular

O Instant procura filmes e episódios prontos na sua biblioteca do TorBox. Ele roda no Nuvio Mobile Full e usa o player interno. O [manifesto](../instant/manifest.json) carrega o [JavaScript](../instant/provider.js). Os [selos Fusion](../instant/badges.json) são opcionais. Não depende de servidor doméstico, app modificado ou rotina de preparação de episódios.

## Configuração no Nuvio Mobile Full 1.0.1

1. No perfil desejado, tenha uma fonte de metadados para encontrar os títulos. O teste no Android usou Cinemeta.
2. Em **Perfil → Conteúdo & Descoberta → Plugins**, ative os plugins e instale a URL HTTPS do [manifesto do Instant](../instant/manifest.json). No GitHub, abra o arquivo e copie a URL do botão **Raw** na revisão desejada.
3. Abra **Provider settings** do Kazuji Instant, preencha a chave do TorBox e toque em **Save**. A chave nativa do Nuvio não é importada automaticamente. A configuração é local e depende do perfil e da URL do repositório.
4. Em **Reprodução → Áudio**, prefira **Português (Brasil)** e depois **Idioma original**. Em **Legendas**, selecione **Português (Brasil)** e desative **Utilizar legendas forçadas** para dar preferência à legenda completa também com áudio brasileiro. A escolha da faixa durante a reprodução cabe ao Nuvio.
5. Em **Reprodução → Seleção de streams**, use os ajustes abaixo se quiser iniciar o resultado principal automaticamente.

| Ajuste | Valor testado |
| --- | --- |
| Reutilizar Último Link | Desativado |
| Seleção automática | Reproduzir correspondência regex automaticamente |
| Padrão Regex | `^Kazuji Instant Kazuji Instant` |
| Escopo | Apenas plugins ativados |
| Plugins permitidos | Marque somente Kazuji Instant |
| Tempo limite de seleção | 30 segundos |

O nome aparece duas vezes no padrão porque essa versão do Nuvio junta o nome do provedor e o do resultado. Assim, **Reserva dublada** fica disponível para escolha manual. Para abrir a lista diretamente, mantenha pressionado o episódio e use **Reproduzir manualmente**.

## Como ler a lista

O Instant classifica os próprios resultados. A primeira opção recebe o nome **Kazuji Instant**. Quando há uma alternativa dublada em 1080p para um 4K legendado, ela aparece como **Reserva dublada**. A ordenação entre provedores é do Nuvio.

Em episódios, o rótulo traz temporada, episódio e o título do catálogo em português quando confirmado. Em filmes, o nome do arquivo pode identificar versão do diretor, versão estendida, corte final, versão de cinema, versão sem cortes, IMAX, remasterização ou restauração.

O símbolo 🔊 identifica áudio, 💬 identifica legenda completa e ★ marca o áudio no idioma original. O código de região só aparece se a faixa o identificar. A lista destaca PT-BR e o idioma original. Com muitas opções, +N conta os demais idiomas em cada linha. Ative **Mostrar todos os idiomas** nas configurações do plugin para expandir as duas linhas.

**⚡ Pronto** significa que o Instant verificou o arquivo acessível pela sua conta. Uma solicitação pendente não entra na lista do Instant. O selo **Pendente** é reservado a fontes que informam esse estado explicitamente. A disponibilidade do arquivo e a seleção automática são independentes.

## Como ativar os selos

1. Em **Perfil → Layout → Streams → URLs de emblemas Fusion**, importe a URL Raw do [pacote do Instant](../instant/badges.json) da mesma revisão do plugin.
2. Ative **Mostrar no player**. Se houver vários pacotes, escolha o do Instant para o player.

Os selos gráficos usam uma bandeira retangular sem sigla, o ícone da faixa e uma estrela no áudio original. Um globo indica que o arquivo informa o idioma sem um país específico, como inglês sem região ou espanhol latino-americano. O player limita a fileira à largura disponível. Os símbolos indicam as faixas disponíveis no arquivo, mesmo que outra esteja selecionada.

O [Nuvio Mobile 1.0.1](https://github.com/NuvioMedia/NuvioMobile/blob/1.0.1/composeApp/src/commonMain/kotlin/com/nuvio/app/features/streams/StreamsRepository.kt#L431-L471) aplica o Fusion aos resultados de add-ons. A lista de plugins JavaScript mostra texto e símbolos. O [player](https://github.com/NuvioMedia/NuvioMobile/blob/1.0.1/composeApp/src/commonMain/kotlin/com/nuvio/app/features/player/PlayerBadges.kt#L20-L48) também pode reconhecer as faixas pelo nome do resultado.

## O que libera o Play

O Instant usa os metadados do TMDB fornecidos pelo Nuvio para conferir título, ano e idioma original. Em séries, a temporada e o episódio precisam coincidir com o arquivo, inclusive em pacotes. Se o ano estiver ausente, a série precisa ser identificada sem ambiguidade ou o título do episódio precisa coincidir com o do TMDB. Um nome genérico, como apenas `S01E02.mkv`, exige identificação da obra e do ano também na pasta.

A [busca na biblioteca](https://api-docs.torbox.app/operations/search_downloads) inclui os arquivos de downloads disponíveis. O Instant faz leituras parciais no [WebDAV do TorBox](https://support.torbox.app/en/articles/14662867-torbox-webdav). Confere o tamanho da resposta e o tamanho total do arquivo. Lê inicialmente 64 KiB e, se necessário, até 256 KiB no total por arquivo. Em MP4 e M4V, pode pular os dados de vídeo para alcançar os metadados no fim.

- A resolução vem da faixa de vídeo. A ordem é 4K, 2K, 1080p e 720p. O rótulo 2K segue a classe 1440p do Nuvio. Um vídeo de 3840×1606 conta como 4K, um de 2560×1068 como 2K e um de 1920×802 como 1080p mesmo se tiver “DS4K” no nome.
- A maior resolução elegível vence. Em caso de empate, a ordem é áudio brasileiro com original e legenda brasileira, áudio brasileiro com legenda brasileira, áudio brasileiro sozinho e áudio original com legenda brasileira.
- O idioma e a região vêm das tags e dos nomes das faixas. Apenas “DUAL”, “por” ou “pt” não identifica português brasileiro. Uma legenda marcada como forçada ou só de placas e músicas não vale como legenda completa. A análise não assiste ao vídeo nem confere cada fala.
- Um 4K em áudio original com legenda pode ter uma reserva dublada em 1080p. Sem arquivo confirmado, o Instant não retorna resultado. O seletor só pode exibir alternativas se houver outras fontes de vídeo no perfil.

## Privacidade e limites

A chave fica nas configurações locais do fornecedor. O Nuvio 1.0.1 pode exibi-la ao reabrir o campo. Use um manifesto de confiança e evite compartilhar telas de configuração. Apenas o TorBox recebe a chave do TorBox nas requisições do plugin. O player interno recebe um cabeçalho de autenticação sensível para abrir o arquivo. Evite copiar cabeçalhos ou exportá-los para outros players.

O plugin só faz leituras. Ele não adiciona nem remove downloads. Algo disponível no cache geral do TorBox ainda pode estar fora da sua biblioteca. O WebDAV também pode demorar até 15 minutos para refletir um arquivo novo. Arquivos sem metadados suficientes, contêineres incompatíveis, limites do aplicativo e indisponibilidade de rede podem deixar um título sem resultado. A resolução escolhida independe da capacidade de decodificação do aparelho e da velocidade da rede.

## Desenvolvimento

Edite os módulos em [src/instant](../src/instant/) e execute `npm run build`. O gerador mantém os dois arquivos do Instant separados do catálogo do agregador. `npm run check`, `npm test` e `npm run check:badge-images` verificam o projeto. [Os testes do Instant](../test/instant.test.js) exercitam o JavaScript gerado pela mesma interface que o Nuvio carrega. Usam respostas e contêineres sintéticos, sem credenciais reais.

Para gerar as imagens, rode `npm ci --prefix scripts/instant-badges --ignore-scripts` e `npm run render:instant-badges`. Para conferir a reprodução exata do JSON, rode `npm run render:instant-badges -- --check`. As dependências de renderização só são usadas no desenvolvimento.

O [gerador](../scripts/instant-badges/render.js) usa as bandeiras vetoriais de 16 × 12 do [Flagpack 2.1.0](https://github.com/Yummygum/flagpack-core) sob [licença MIT](../scripts/instant-badges/FLAGPACK-LICENSE), pictogramas próprios e os [glifos do projeto](FUSION.md). As imagens PNG estão incorporadas ao JSON. O pacote principal de 54 emblemas continua separado.
