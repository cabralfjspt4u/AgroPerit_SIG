# Base partilhada online: passo a passo (Supabase)

**Como fica:** uma pessoa (o administrador) carrega os Excel; até 5 pessoas, todas convidadas por si, consultam os mesmos dados. Ninguém se regista sozinho. Os nomes e NIF ficam numa base de dados protegida por login, não no GitHub.

Os nomes dos menus do Supabase mudam de vez em quando; se um nome não for exatamente este, procure o parecido.

## Parte 1 – Criar a base (uma só vez, cerca de 20 minutos)

**1. Criar o projeto**
1. Vá a **supabase.com**, clique em **Start your project** e entre.
2. Clique em **New project**. Nome: `AGROPERIT`. Em *Database password* escolha uma palavra-passe forte e **guarde-a** (não é a das pessoas). Em *Region* escolha uma da **Europa**.
3. Clique em **Create new project** e espere uns 2 minutos.

**2. Criar as tabelas**
1. No menu da esquerda, clique em **SQL Editor** e depois em **New query**.
2. No GitHub, abra o ficheiro `sql/supabase-setup.sql` do repositório, copie **tudo** e cole no Supabase.
3. Clique em **Run**. Deve aparecer "Success".

**3. Dizer quem faz parte da equipa (e quem carrega dados)**
1. Ainda no **SQL Editor**, clique em **New query** e cole isto, trocando pelos emails verdadeiros:
```sql
insert into public.equipa (email, papel) values
  ('o.seu@email.pt',   'admin'),
  ('pessoa2@email.pt', 'leitor'),
  ('pessoa3@email.pt', 'leitor'),
  ('pessoa4@email.pt', 'leitor'),
  ('pessoa5@email.pt', 'leitor')
on conflict (email) do update set papel = excluded.papel;
```
2. Clique em **Run**. **admin** = pode carregar dados. **leitor** = só consulta. Só entra quem estiver nesta lista.

**4. Fechar o registo livre**
1. Clique em **Authentication** e depois em **Sign In / Providers** (ou *Settings*).
2. Desligue **Allow new users to sign up** e grave.

**5. Criar as contas (o "convite")**
1. Em **Authentication → Users**, clique em **Add user → Create new user**.
2. Escreva o email e uma palavra-passe provisória. Marque **Auto Confirm User**. Clique em **Create user**.
3. Repita para cada pessoa. Entregue a cada uma o email e a palavra-passe provisória por um meio seguro. Cada pessoa pode depois mudar a sua com "Esqueci-me da palavra-passe".
4. Use sempre **Create new user** com palavra-passe. Evite **Invite user**: depende de o Supabase conseguir enviar emails, o que no plano gratuito muitas vezes **não funciona** (ver “Problemas comuns”). Uma conta só “convidada” não tem palavra-passe e dá sempre “palavra-passe incorreta”.

**6. Indicar o endereço do site**
1. Em **Authentication → URL Configuration**, em **Site URL**, escreva o endereço do seu site (por exemplo `https://O-SEU-UTILIZADOR.github.io/agroperit-parcelario/`) e grave.

**7. Copiar os dados de ligação**
1. Clique na roda dentada **Project Settings** e depois em **API** (ou *Data API / API Keys*).
2. Copie o **Project URL** e a chave **anon / public**. O URL é só `https://xxxxxxxx.supabase.co`, **sem** nada a seguir (sem `/rest/v1/`).
3. **Nunca** copie nem partilhe a chave **service_role**.

**8. Colar no site**
1. No GitHub, abra o repositório, entre na pasta `js` e abra `config.js`.
2. Clique no lápis (**Edit**) e cole o URL e a chave entre as aspas `''`. Clique em **Commit changes**.

## Parte 2 – Manter a base sempre ativa (muito importante)

O plano gratuito do Supabase pausa o projeto quando passa cerca de uma semana sem atividade. O repositório já traz uma rotina que "acorda" a base de 2 em 2 dias, sozinha.
1. No GitHub, clique no separador **Actions**. Se pedir, clique em **I understand my workflows, go ahead and enable them**.
2. Clique em **Manter a base ativa** e depois em **Run workflow**.
3. Passado um minuto deve aparecer um visto **verde**. A partir daí corre sozinha.
4. Se alguma vez ficar a **vermelho**, abra-a e veja a mensagem. Quase sempre é o `config.js` sem os dados, ou o projeto já pausado.
5. Se o projeto chegar a pausar, no Supabase clique em **Restore project**. Os dados mantêm-se durante algum tempo.

Nota: o GitHub desliga rotinas agendadas em repositórios públicos sem atividade durante 60 dias. A rotina faz sozinha uma pequena "atividade" antes disso, mas convém ver o separador Actions de vez em quando.

## Parte 3 – No dia a dia

- **Administrador:** abre `base.html`, entra, clica em **Escolher Excel(s)**. O que é novo ou mudou é publicado sozinho (aparece "Publicado na nuvem"). Também obtém os polígonos do IFAP aqui.
- **Os outros:** entram e veem os dados. Para ver os dados mais recentes clicam em **Atualizar da nuvem**.
- **Terminar sessão** apaga os dados da memória do navegador. Nada fica guardado no computador de quem consulta.
- **Se o administrador mudar de computador:** não há problema, a base está na nuvem.

## Problemas comuns

**Obter polígonos do IFAP não mostra nada**
A página diz agora, ao terminar, quantas subparcelas ficaram com polígono, quantas só com a parcela inteira, quantas não foram encontradas no IFAP e o **motivo das falhas**. Os polígonos aparecem logo no mapa (use "Centrar nos polígonos"). A consulta é feita por parcela, e há um botão "Parar". Se o serviço do IFAP estiver lento ou em baixo, repita mais tarde.

**“permission denied for table …”** (por exemplo `estado`)
Faltam as permissões de acesso às tabelas. No **SQL Editor**, em **New query**, cole e execute (**Run**) o bloco `grant usage … to authenticated;` que está no fim da secção 3 do ficheiro `sql/supabase-setup.sql` (ou volte a executar o ficheiro inteiro: não estraga nada). Depois recarregue a página com **Ctrl+F5**.

**“Invalid path specified in request URL”**
O URL em `js/config.js` tem um pedaço a mais (por exemplo `/rest/v1/`). Deixe só `https://xxxxxxxx.supabase.co`. A página já corrige isto sozinha, mas convém deixar o ficheiro certo.

**“Email ou palavra-passe incorretos”**
1. Confirme o email (sem espaços) e escreva a palavra-passe à mão em vez de copiar e colar (colar pode trazer um espaço no fim).
2. Em **Authentication → Users**, veja se a conta existe. Se foi criada por **Invite user**, ou se não está confirmada, apague-a e crie-a de novo com **Create new user** e **Auto Confirm User** marcado.
3. Confirme que o `js/config.js` tem o URL e a chave **anon / public** do **mesmo** projeto.
4. A página mostra agora o motivo verdadeiro por baixo do botão **Entrar**. Se for outro motivo, siga o que ela diz.

**Repor a palavra-passe de alguém (sem depender de email)**
1. **Authentication → Users**, clique nos três pontos da linha da pessoa e em **Delete user**.
2. **Add user → Create new user**: o mesmo email, uma nova palavra-passe provisória e **Auto Confirm User** marcado. A pessoa continua na lista `equipa` (a ligação é pelo email).

**“Não recebo o email de recuperação / de convite”**
O serviço de email que vem de origem no Supabase é só para testes: tem um limite muito baixo de mensagens por hora e, nos projetos novos, só envia para endereços de membros da sua organização no Supabase. Por isso as pessoas convidadas normalmente não recebem nada. Duas saídas:
- **A mais simples (recomendada para 5 pessoas):** não usar email. O administrador cria as contas e repõe palavras-passe como acima.
- **Mais completa:** ligar um serviço próprio de envio de emails (em **Authentication → Emails → SMTP Settings**, com um fornecedor de email transacional). Exige criar conta nesse fornecedor e validar o domínio ou o remetente. Se quiser, ajudo a escolher e a configurar.

## Versão com Sinistros, referência e acesso a todo o site

**1. Atualizar o Supabase (obrigatório).** No **SQL Editor → New query**, cole **tudo** o que está em `sql/supabase-setup.sql` (versão nova) e clique em **Run**. Deve aparecer "Success". Acrescenta a referência às adesões e as tabelas dos sinistros (causas, sinistros e avaliações) e as regras para que os leitores nunca recebam o que está no arquivo-morto. Se der erro, copie a mensagem.

**2. Substituir os ficheiros no GitHub** pelos do novo ZIP (pastas `js`, `css`, `sql` e os `.html`: `index.html`, `base.html`, `sinistros.html`).

**3. Acesso a todo o site.** Com o `js/config.js` preenchido, **todas** as páginas (Mapa rápido, Parcelário e Sinistros) pedem login antes de abrir, e há um "Sair" no menu. Só entra quem estiver na tabela `equipa` e tiver conta. Nota honesta: o GitHub Pages não consegue bloquear páginas no servidor; o painel de login está na própria página. O que fica realmente protegido é a **base de dados** (o Supabase não devolve nada sem login). O Mapa rápido não tem dados seus. Se um dia quiser bloquear as páginas à porta, o caminho é o Cloudflare Access.

**4. Começar com a tabela limpa.** Em **Parcelário → Gerir dados → Apagar TUDO e começar limpo**, e depois importe os Excel.

## Referência (ano ou campanha)
Cada Excel importado fica com uma **referência**. Por defeito é o ano mais comum na coluna "Início" (por exemplo, 2026); pode escrever outra no campo "Referência". Os mesmos dados com referências diferentes ficam separados. Para arquivar tudo o que é de um ano: **Gerir dados → Arquivar uma referência inteira**. No **Arquivo-morto** restaura-se por referência ou por tomador.

## Sinistros
Página **Sinistros**:
- Escolha um tomador (escreva e escolha na lista) e clique em **Criar sinistro para este tomador**, com a causa. Depois escreva a **percentagem apurada** de cada subparcela.
- Causas de origem: Geada, Granizo, Tornado, Tromba de água, Queda de neve e Escaldão. Pode acrescentar mais (e indicar de que risco da tabela vem o PMI).
- **Cadeia:** cada sinistro incide sobre o remanescente do anterior. 100 kg com 20% e depois 20% → perde 20 kg, depois 16 kg, ficam 64 kg (36% no total).
- **Direito a indemnização:** quando o prejuízo acumulado é **superior** ao PMI da causa (PMI da tabela de cada subparcela). Ex.: 12% + 12% dão 22,56% e ultrapassam 20%. Não se calcula o valor da indemnização.
- Se a causa ainda não estiver definida, a linha fica "Por definir".
- **Importar Excel:** só se carregam as colunas de percentagem (ex.: "% 1ª Avaliação/Sinistro"); as contas fazem-se na página. As subparcelas têm de existir já no Parcelário.

## Atualizar uma base que já criou (versão com arquivo-morto e "Gerir dados")

1. No Supabase, **SQL Editor → New query**, cole **tudo** o que está em `sql/supabase-setup.sql` (a versão nova) e clique em **Run**. Deve aparecer "Success". Pode correr as vezes que for preciso. Se aparecer um erro, copie a mensagem.
2. No GitHub, substitua os ficheiros pelos do novo ZIP (pastas `js`, `css` e `sql`, mais `base.html`).
3. Recarregue a página com **Ctrl+F5** e entre como administrador.
4. Para começar com uma tabela limpa: **Gerir dados → Apagar TUDO e começar limpo** e escreva `APAGAR TUDO`.
5. Importe os Excel outra vez.

Esta atualização muda a tabela `item` (acrescenta a identificação completa da subparcela, a idade em texto e o arquivo-morto). Se já tinha dados, apague-os primeiro como no passo 4.

## Gerir dados (só o administrador)

- **Arquivar (ocultar)**: a subparcela e o seu polígono deixam de aparecer em tudo (tabelas, mapa, totais, KML e CSV), **para todos**. Os leitores nem sequer recebem esses dados. Ficam guardadas no **Arquivo-morto** (fechado por defeito) e podem ser restauradas por tomador ou todas de uma vez.
- **Apagar de vez**: desaparece mesmo, também na nuvem, incluindo adesões, subparcelas e polígonos que fiquem sem uso. Pede para escrever `APAGAR`.
- **Apagar TUDO e começar limpo**: esvazia tudo, incluindo o arquivo-morto. Pede para escrever `APAGAR TUDO`.
- Cada linha da tabela tem os botões **ocultar** e **apagar**. Os botões grandes atuam em todas as subparcelas que estão a ser mostradas (use os filtros primeiro).
- Se importar outra vez linhas que estão no arquivo-morto, elas **continuam arquivadas**.

## O acesso continua livre / não aparece o "Sair"

Isto quer dizer que o login **não está ativo**: o ficheiro `js/config.js` do repositório está vazio, não existe, ou o navegador está a mostrar uma versão antiga.
1. No GitHub, abra a pasta `js` e o ficheiro `config.js`. Têm de estar preenchidos o `supabaseUrl` (só `https://xxxxxxxx.supabase.co`) e o `supabaseKey` (chave "anon / public"). Se estiver vazio, cole outra vez os dados (Supabase → Project Settings → API) e faça **Commit changes**.
2. Confirme no navegador: abra `https://O-SEU-SITE/js/config.js`. Deve mostrar o seu endereço do Supabase. Se mostrar vazio ou "404", é isso.
3. Recarregue com **Ctrl+F5** (ou abra numa janela privada).
4. Este ZIP **já não traz** o `config.js` (traz só `config.exemplo.js`), para as atualizações não apagarem os seus dados. Se for a primeira instalação, crie o `js/config.js` copiando o exemplo.
5. Quando o login está desligado num site publicado, as páginas mostram uma **faixa amarela** em baixo a avisar. Se vir a faixa, o login não está ativo.
6. Com o login ativo, todas as páginas pedem email e palavra-passe antes de abrir, e há **Sair** no menu (e "Terminar sessão" na barra da nuvem).

## Mapa rápido com Excel que tem latitude e longitude (ex.: Madeira)

O Mapa rápido procura os polígonos no serviço público do IFAP. Esse serviço é do Continente e não devolve as parcelas da Madeira (números como 299…/298…), pelo que o mapa saía vazio. Agora:
- Se o Excel tiver colunas **Latitude** e **Longitude**, as parcelas que o IFAP não encontra aparecem **pela posição** (uma bolinha), com um círculo tracejado com a mesma área (é só uma aproximação).
- Pode marcar **"Usar só as coordenadas do Excel"** para nem consultar o IFAP (mais rápido).
- O KML e o GeoJSON levam essas posições como pontos.
- Quando o IFAP encontra a parcela, desenha-se o polígono verdadeiro.

## Retirar ou acrescentar pessoas
- **Retirar:** no **SQL Editor** execute `delete from public.equipa where email = 'pessoa@email.pt';` e apague a conta em **Authentication → Users**.
- **Acrescentar:** repita os passos 3 e 5 da Parte 1.

## Cópias de segurança
Tanto quanto sei, o plano gratuito não faz cópias automáticas diárias (confirme). Por isso o administrador deve guardar de vez em quando **Guardar cópia compactada** e conservá-la num sítio seguro, **nunca no GitHub**.

## Segurança em resumo
- A chave `anon` pode estar no site: sem login, a base não devolve nada.
- Só quem estiver na tabela `equipa` e tiver conta criada entra.
- Só o `admin` consegue escrever.
- Use palavras-passe fortes e diferentes das de outros serviços.
- Os NIF e nomes passam a estar num serviço de terceiros (Supabase). Tem de cumprir o RGPD: valide com um jurista ou com o encarregado de proteção de dados.
