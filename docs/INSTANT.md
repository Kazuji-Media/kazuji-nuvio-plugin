# Kazuji Instant no celular

O Instant procura filmes e episódios prontos na sua biblioteca do TorBox. Ele roda no Nuvio Mobile Full e usa o player interno. O [manifesto](../instant/manifest.json) carrega o [JavaScript](../instant/provider.js). Os [selos Fusion](../instant/badges.json) são opcionais. Não depende de servidor doméstico, app modificado ou rotina de preparação de episódios.

## Configuração no Nuvio Mobile Full 1.0.1

1. No perfil desejado, tenha uma fonte de metadados para encontrar os títulos. O teste no Android usou Cinemeta.
2. Em **Perfil → Conteúdo & Descoberta → Plugins**, ative os plugins e instale a URL HTTPS do [manifesto do Instant](../instant/manifest.json). No GitHub, abra o arquivo e copie a URL do botão **Raw** na revisão desejada.
3. Abra **Provider settings** do Kazuji Instant, preencha a chave do TorBox, escolha **Idioma preferido** e toque em **Save**. O padrão é **Português (Brasil)**. A chave nativa do Nuvio não é importada automaticamente. A configuração é local e depende do perfil e da URL do repositório.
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

O resultado principal e a reserva mostram apenas o idioma original e o escolhido no perfil. O Instant omite as demais faixas dos rótulos, sem indicar quantas foram ocultadas. A versão 1.2 ignora a opção antiga **Mostrar todos os idiomas**. Após mudar o idioma, use **Atualizar streams** se o Nuvio reutilizar a lista anterior.

Em **🎬 JA-JP · 🔊💬 PT-BR**, há áudio original japonês e áudio e legenda completa em português brasileiro. O símbolo 🔊 sozinho indica áudio e 💬 sozinho indica legenda completa. A claquete já identifica a faixa original. Quando ela também é a preferida, o Instant evita repetir o áudio como dublagem. A seleção nativa do player continua oferecendo as faixas presentes no arquivo.

**Em cache** significa que o Instant verificou o acesso ao arquivo com sua conta. O cubo verde indica disponibilidade. O amarelo e o vermelho ficam reservados a marcações explícitas de carregamento e indisponibilidade. O Instant só retorna arquivos verificados e não inicia downloads.

## Como ativar os selos

1. Em **Perfil → Layout → Streams → URLs de emblemas Fusion**, importe a URL Raw do [pacote do Instant](../instant/badges.json).
2. Selecione o novo pacote para a lista e para o player. Ative **Mostrar no player**. Cada área usa um pacote por vez.

**Já tem o Instant 1.2.0?** Para recuperar os selos técnicos, basta atualizar o pacote Fusion. O manifesto, a chave do TorBox e o autoplay permanecem iguais. Confira se a nova importação indica **1.044 emblemas**.

A claquete dourada vem primeiro quando o arquivo tem áudio original, seguida de resolução, cubo do TorBox e faixas. O selo combinado tem o alto-falante no alto à esquerda e a legenda embaixo à direita. A bandeira retangular vem depois do símbolo. Um globo indica que a faixa identifica o idioma sem um país específico, como inglês sem região ou espanhol latino-americano.

O pacote inclui os selos técnicos do [catálogo Fusion original](https://kazuji-media.github.io/kazuji-nuvio-plugin/badges.json). Eles aparecem conforme os dados que o Nuvio recebe do player e da fonte. Por exemplo, um filme pode trazer HDR10+, Dolby Vision, IMAX, versão do diretor, versão estendida, Dolby Atmos, 5.1, BluRay, HEVC e 10 bits. Os selos de edição reconhecem os rótulos do Instant em português e as marcações em inglês. O player exibe apenas os primeiros selos que couberem na fileira. Uma fonte que não informa a edição ou o formato pode ficar sem o selo correspondente.

O [Nuvio Mobile 1.0.1](https://github.com/NuvioMedia/NuvioMobile/blob/1.0.1/composeApp/src/commonMain/kotlin/com/nuvio/app/features/streams/StreamsRepository.kt#L431-L471) aplica o Fusion aos resultados de add-ons. A lista de plugins JavaScript mostra texto e símbolos. O [player](https://github.com/NuvioMedia/NuvioMobile/blob/1.0.1/composeApp/src/commonMain/kotlin/com/nuvio/app/features/player/PlayerBadges.kt#L20-L48) também pode reconhecer as faixas pelo nome do resultado.

## O que libera o Play

O Instant usa os metadados do TMDB fornecidos pelo Nuvio para conferir título, ano e idioma original. Em séries, a temporada e o episódio precisam coincidir com o arquivo, inclusive em pacotes. Se o ano estiver ausente, a série precisa ser identificada sem ambiguidade ou o título do episódio precisa coincidir com o do TMDB. Um nome genérico, como apenas `S01E02.mkv`, exige identificação da obra e do ano também na pasta.

A [busca na biblioteca](https://api-docs.torbox.app/operations/search_downloads) inclui os arquivos de downloads disponíveis. O Instant faz leituras parciais no [WebDAV do TorBox](https://support.torbox.app/en/articles/14662867-torbox-webdav). Confere o tamanho da resposta e o tamanho total do arquivo. Lê inicialmente 64 KiB e, se necessário, até 256 KiB no total por arquivo. Em MP4 e M4V, pode pular os dados de vídeo para alcançar os metadados no fim.

- A resolução vem da faixa de vídeo. A ordem é 4K, 2K, 1080p e 720p. O rótulo 2K segue a classe 1440p do Nuvio. Um vídeo de 3840×1606 conta como 4K, um de 2560×1068 como 2K e um de 1920×802 como 1080p mesmo se tiver “DS4K” no nome.
- A maior resolução elegível vence. Na mesma resolução, o Instant prioriza áudio preferido com original e legenda completa no idioma preferido, depois áudio preferido com legenda, áudio preferido sozinho e por fim áudio original com legenda no idioma preferido. A região escolhida precisa coincidir com a da faixa.
- O idioma e a região vêm das tags e dos nomes das faixas. Apenas “DUAL”, “por” ou “pt” não identifica português brasileiro. Uma legenda marcada como forçada ou só de placas e músicas não vale como legenda completa. A análise não assiste ao vídeo nem confere cada fala.
- Um 4K em áudio original com legenda pode ter uma reserva dublada em 1080p. Sem arquivo confirmado, o Instant não retorna resultado. O seletor só pode exibir alternativas se houver outras fontes de vídeo no perfil.

## Privacidade e limites

A chave fica nas configurações locais do fornecedor. O Nuvio 1.0.1 pode exibi-la ao reabrir o campo. Use um manifesto de confiança e evite compartilhar telas de configuração. Apenas o TorBox recebe a chave do TorBox nas requisições do plugin. O player interno recebe um cabeçalho de autenticação sensível para abrir o arquivo. Evite copiar cabeçalhos ou exportá-los para outros players.

O plugin só faz leituras. Ele não adiciona nem remove downloads. Algo disponível no cache geral do TorBox ainda pode estar fora da sua biblioteca. O WebDAV também pode demorar até 15 minutos para refletir um arquivo novo. Arquivos sem metadados suficientes, contêineres incompatíveis, limites do aplicativo e indisponibilidade de rede podem deixar um título sem resultado. A resolução escolhida independe da capacidade de decodificação do aparelho e da velocidade da rede.

## Desenvolvimento

Edite os módulos em [src/instant](../src/instant/) e execute `npm run build`. O gerador mantém os dois arquivos do Instant separados do catálogo do agregador. `npm run check`, `npm test` e `npm run check:badge-images` verificam o projeto. [Os testes do Instant](../test/instant.test.js) exercitam o JavaScript gerado pela mesma interface que o Nuvio carrega. Usam respostas e contêineres sintéticos, sem credenciais reais.

Para gerar as imagens, rode `npm ci --prefix scripts/instant-badges --ignore-scripts` e `npm run render:instant-badges`. Para conferir a reprodução exata do JSON, rode `npm run render:instant-badges -- --check`. As dependências de renderização só são usadas no desenvolvimento.

O [gerador](../scripts/instant-badges/render.js) usa as bandeiras vetoriais de 16 × 12 do [Flagpack 2.1.0](https://github.com/Yummygum/flagpack-core) sob [licença MIT](../scripts/instant-badges/FLAGPACK-LICENSE), pictogramas próprios e os [glifos do projeto](FUSION.md). O catálogo principal de 54 emblemas continua disponível separadamente. O Instant incorpora os PNGs de 41 deles, conserva os próprios selos de 4K, 1080p e 720p e substitui os dez selos antigos de idioma e áudio múltiplo pela identificação das faixas escolhidas. Execute `npm run build:badges` antes de regenerar o Instant se mudar o catálogo principal.
