# Kazuji Instant no celular

O Instant procura filmes e episódios prontos na sua biblioteca do TorBox. Ele roda no Nuvio Mobile Full e usa o player interno. Os dois arquivos publicados são o [manifesto](../instant/manifest.json) e o [JavaScript](../instant/provider.js). Não depende de servidor doméstico, app modificado ou rotina de preparação de episódios.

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

## O que libera o Play

O Instant usa os metadados do TMDB fornecidos pelo Nuvio para conferir título, ano e idioma original. Em séries, a temporada e o episódio precisam coincidir com o arquivo, inclusive em pacotes. Se o ano estiver ausente, a série precisa ser identificada sem ambiguidade ou o título do episódio precisa coincidir com o do TMDB. Um nome genérico, como apenas `S01E02.mkv`, exige identificação da obra e do ano também na pasta.

A [busca na biblioteca](https://api-docs.torbox.app/operations/search_downloads) inclui os arquivos de downloads disponíveis. O Instant faz leituras parciais no [WebDAV do TorBox](https://support.torbox.app/en/articles/14662867-torbox-webdav). Confere o tamanho da resposta e o tamanho total do arquivo. Lê inicialmente 64 KiB e, se necessário, até 256 KiB no total por arquivo. Em MP4 e M4V, pode pular os dados de vídeo para alcançar os metadados no fim.

- A resolução vem da faixa de vídeo. Um vídeo de 3840×1606 conta como 4K. Um de 1920×802 conta como 1080p mesmo se tiver “DS4K” no nome. A última opção é 720p.
- A maior resolução elegível vence. Em caso de empate, a ordem é áudio brasileiro com original e legenda brasileira, áudio brasileiro com legenda brasileira, áudio brasileiro sozinho e áudio original com legenda brasileira.
- O idioma e a região vêm das tags e dos nomes das faixas. Apenas “DUAL”, “por” ou “pt” não identifica português brasileiro. Uma legenda marcada como forçada ou só de placas e músicas não vale como legenda completa. A análise não assiste ao vídeo nem confere cada fala.
- Um 4K em áudio original com legenda pode ter uma reserva dublada em 1080p. Sem arquivo confirmado, o Instant não retorna resultado. O seletor só pode exibir alternativas se houver outras fontes de vídeo no perfil.

## Privacidade e limites

A chave fica nas configurações locais do fornecedor. O Nuvio 1.0.1 pode exibi-la ao reabrir o campo. Use um manifesto de confiança e evite compartilhar telas de configuração. Apenas o TorBox recebe a chave do TorBox nas requisições do plugin. O player interno recebe um cabeçalho de autenticação sensível para abrir o arquivo. Evite copiar cabeçalhos ou exportá-los para outros players.

O plugin só faz leituras. Ele não adiciona nem remove downloads. Algo disponível no cache geral do TorBox ainda pode estar fora da sua biblioteca. O WebDAV também pode demorar até 15 minutos para refletir um arquivo novo. Arquivos sem metadados suficientes, contêineres incompatíveis, limites do aplicativo e indisponibilidade de rede podem deixar um título sem resultado. A resolução escolhida independe da capacidade de decodificação do aparelho e da velocidade da rede.

## Desenvolvimento

Edite os módulos em [src/instant](../src/instant/) e execute `npm run build`. O gerador mantém os dois arquivos do Instant separados do catálogo do agregador. `npm run check`, `npm test` e `npm run check:badge-images` verificam o projeto. [Os testes do Instant](../test/instant.test.js) exercitam o JavaScript gerado pela mesma interface que o Nuvio carrega. Usam respostas e contêineres sintéticos, sem credenciais reais.
