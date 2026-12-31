# Fotos: sharp 0.35, cliente S3 da AWS e Versity Gateway

Lido em 31/12/2026: sharp ([construtor](https://sharp.pixelplumbing.com/api-constructor), [saída](https://sharp.pixelplumbing.com/api-output), [utilidades](https://sharp.pixelplumbing.com/api-utility)), AWS SDK v3 ([checksums](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/s3-checksums.html), [opções do cliente](https://github.com/aws/aws-sdk-js-v3/blob/main/supplemental-docs/CLIENTS.md)), [Versity Gateway](https://github.com/versity/versitygw) e [OWASP File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

**sharp**
- `limitInputPixels` tem padrão de cerca de 268 milhões de pixels: baixar para o que o projeto usa.
- `failOn` padrão `'warning'`, o indicado para arquivo de terceiros: imagem cortada ou corrompida vira erro.
- `autoOrient` padrão `false`: sem ele, a foto de celular pode sair deitada, porque a orientação do EXIF some junto com os metadados.
- Metadados saem por padrão, e a cor vira sRGB. `withMetadata`, `keepExif` e parecidos os trazem de volta.
- `timeout({ seconds })` padrão 0 (sem prazo).
- `sharp.block` e `sharp.unblock` ligam e desligam leitores do libvips **no processo inteiro**. O projeto bloqueia `VipsForeignLoad` e libera só JPEG, PNG e WebP a partir de Buffer: ler de arquivo ou stream falha de propósito.
- Exige Node 20.9 ou mais novo.

**Cliente S3**
- Desde a 3.729 o SDK manda CRC32 por padrão, e parte dos serviços compatíveis recusa. `requestChecksumCalculation` e `responseChecksumValidation` em `'WHEN_REQUIRED'` evitam isso.
- `forcePathStyle: true` para servidor sem um nome de host por bucket.
- *No código:* `requestTimeout` sozinho só gera um aviso; quem interrompe é `throwOnRequestTimeout: true` (`@smithy/types`, `httpHandlerInitialization.d.ts`).
- Apagar um objeto que não existe responde com sucesso.

**Versity Gateway**
- Servidor S3 sobre uma pasta comum. Chave raiz em `ROOT_ACCESS_KEY` e `ROOT_SECRET_KEY`; `--health <caminho>` abre a rota de saúde.
- *Medido no projeto:* sem política, a leitura anônima dá 403. Com `Allow` de `s3:GetObject` em `<bucket>/products/*`, ler dali dá 200, e listar, gravar e apagar continuam em 403. Criar de novo um bucket próprio dá `BucketAlreadyOwnedByYou`.
- O MinIO, a escolha comum para isso, teve o repositório arquivado em 2026.

**Recusa no meio do envio (Node 24)**
- *Medido no projeto:* responder com `connection: close` enquanto o cliente ainda envia 8 MB derruba a conexão antes de ele ler a resposta (`fetch`: 19 de 20). Sem esse header, o Node descarta o resto do corpo e a resposta chega sempre.

**OWASP**
- Lista de tipos aceitos, sem confiar no `Content-Type`; nome gerado pela aplicação; limite de tamanho; só quem tem permissão envia; arquivos servidos de outro endereço; imagem refeita por uma biblioteca com formatos e recursos limitados.
