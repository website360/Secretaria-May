# Deploy num servidor cPanel/WHM

Roteiro para subir a Secretaria IA num subdomínio de um servidor com WHM e acesso root.

O cPanel entra só na borda: subdomínio, certificado e proxy reverso. A aplicação, o
PostgreSQL e o Redis vivem fora da estrutura de contas do painel, em `/opt`. Isso é
proposital — o "Setup Node.js App" do cPanel roda **um** processo, e aqui são dois.

> **Não tente rodar pelo Application Manager / Passenger do cPanel.** O worker é um segundo
> processo permanente, e o Passenger não tem onde encaixá-lo.

---

## 1. Pré-requisitos no servidor

```bash
# Node 20+ — confira o que já existe
node -v

# PostgreSQL 16
dnf install -y postgresql16-server postgresql16
/usr/pgsql-16/bin/postgresql-16-setup initdb
systemctl enable --now postgresql-16

# Redis 7 — filas do BullMQ e o pub/sub do tempo real
dnf install -y redis
systemctl enable --now redis
```

> Em Ubuntu/Debian, troque `dnf` por `apt` e os nomes de pacote (`postgresql`, `redis-server`).

Redis e PostgreSQL devem escutar **apenas em localhost**. Nenhum dos dois precisa de porta
aberta para fora, e deixar aberta num servidor público é convite. Confira:

```bash
ss -lntp | grep -E '5432|6379'   # deve mostrar 127.0.0.1, nunca 0.0.0.0
```

## 2. Usuário e diretório

```bash
useradd --system --home /opt/secretaria-ia --shell /sbin/nologin secretaria
mkdir -p /opt/secretaria-ia
chown secretaria:secretaria /opt/secretaria-ia
```

Fora de `/home` de propósito: o cPanel mexe no que está dentro das contas dele.

## 3. Banco

```bash
sudo -u postgres psql
```

```sql
CREATE USER secretaria WITH PASSWORD 'troque-por-uma-senha-forte';
CREATE DATABASE secretaria_ia OWNER secretaria;
```

## 4. Código, ambiente e build

Suba o projeto para `/opt/secretaria-ia` (git clone, rsync ou upload) e crie o `.env` a
partir de [.env.production.example](.env.production.example).

Gere as duas chaves — **novas**, não as de desenvolvimento:

```bash
openssl rand -base64 32   # AUTH_SECRET
openssl rand -base64 32   # APP_ENCRYPTION_KEY
```

> `APP_ENCRYPTION_KEY` protege a chave da OpenAI, a `GLOBAL_API_KEY` da Evolution e as
> credenciais de todos os canais. **Trocá-la depois invalida tudo que já foi salvo** — e não
> há como recuperar. Guarde junto com o backup do banco.

`APP_URL` precisa ser o subdomínio real com `https://`. É dele que saem as URLs de webhook
gravadas nos provedores; se estiver errado na hora em que um canal conecta, o webhook fica
apontando para o lugar errado no servidor da Evolution e só reconectar o canal conserta.

```bash
cd /opt/secretaria-ia
npm ci
npm run build
npm run db:push
npm run db:seed
chown -R secretaria:secretaria /opt/secretaria-ia
```

> **Não use `npm ci --omit=dev`.** O `next build` precisa do TypeScript, do Tailwind e do
> PostCSS, e o worker roda via `tsx` — todos eles são `devDependencies`. Sem elas o build
> falha e o worker não sobe.

> Se o build morrer por falta de memória num servidor apertado:
> `NODE_OPTIONS=--max-old-space-size=2048 npm run build`.

O `db:push` é o certo aqui porque o projeto ainda não tem migrations versionadas. Quando
passar a ter, troque por `npx prisma migrate deploy`.

## 5. Os dois serviços

```bash
cp deploy/secretaria-web.service    /etc/systemd/system/
cp deploy/secretaria-worker.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now secretaria-web secretaria-worker
systemctl status secretaria-web secretaria-worker
```

Confira o caminho do `npm` nos dois arquivos (`which npm`) — se o Node veio do cPanel ou do
nvm, não vai ser `/usr/local/bin/npm`.

Acompanhar os logs:

```bash
journalctl -u secretaria-web -f
journalctl -u secretaria-worker -f
```

O worker precisa anunciar as filas na subida:

```
[worker] filas ativas: ai-reply, media-process, channel-sync, knowledge-index
```

## 6. Subdomínio e proxy

1. No cPanel da conta, crie o subdomínio.
2. No WHM, rode o **AutoSSL** para emitir o certificado.
3. Instale o include de proxy:

```bash
mkdir -p /etc/apache2/conf.d/userdata/ssl/2_4/<usuario>/<subdominio>
cp deploy/apache-subdominio.conf \
   /etc/apache2/conf.d/userdata/ssl/2_4/<usuario>/<subdominio>/secretaria.conf

/scripts/ensure_vhost_includes --user=<usuario>
/scripts/restartsrv_httpd
```

**Se o servidor tiver o NGINX Reverse Proxy do EasyApache ligado**, ele fica na frente do
Apache e também bufferiza. Nesse caso, adicione em
`/etc/nginx/conf.d/users/<usuario>.conf` (ou via include do EA-nginx):

```nginx
location /api/realtime {
    proxy_pass http://127.0.0.1:3000;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
    gzip off;
}
```

Sem isso o inbox abre mas não atualiza sozinho.

## 7. Conferir

```bash
curl -I https://<subdominio>/login                      # 200
curl -N https://<subdominio>/api/realtime               # deve ficar aberto, sem fechar na hora
```

Depois, no painel: entrar como superadmin, cadastrar a chave da OpenAI e o servidor de
WhatsApp em **Integrações**, e trocar as senhas do seed.

## 8. Atualizações

```bash
cd /opt/secretaria-ia
git pull
npm ci
npm run build
npm run db:push          # só se o schema mudou
systemctl restart secretaria-web secretaria-worker
```

**Reinicie os dois sempre que mexer no `schema.prisma`.** O `db:push` altera o banco e
regenera o client, mas os processos que já estão rodando seguem com o client antigo em
memória: campos novos voltam `undefined` e aparecem na tela como `NaN`.

---

## Backup

Duas coisas, e as duas juntas:

- **O banco** — `pg_dump secretaria_ia`
- **A `APP_ENCRYPTION_KEY`** — sem ela o dump é inútil: as credenciais dentro dele não
  descriptografam

O diretório de mídia (`MEDIA_STORAGE_DIR`) é desejável, mas perdê-lo não é fatal: as
transcrições e as descrições ficam no banco. O que some são os arquivos originais.
