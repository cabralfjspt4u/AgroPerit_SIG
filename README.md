# AGROPERIT Parcelário

Site para ver no mapa as parcelas e subparcelas de um ficheiro Excel (polígonos do serviço público do IFAP, fundo de satélite) e exportar para **KML**, com um ponto dentro de cada polígono, para abrir no **Google My Maps**.

AGROPERIT – Peritagens & Avaliações · LEADERGREF LDA

## O que faz

- Lê um Excel (.xlsx, .xls, .csv) com as colunas PARCELA e SUBPARCELA (ou "parcela/subparcela" numa só coluna).
- Procura cada subparcela na camada Ocupações do Solo do IFAP e desenha-a no mapa.
- Ao clicar num polígono mostra a tabela de atributos (dados do IFAP + dados do Excel).
- **Exportar KML**: polígonos e pontos em duas camadas. O ponto **não é o centroide**: é o ponto interior mais afastado dos limites, por isso fica sempre dentro da parcela, mesmo em parcelas em U.
- Também descarrega GeoJSON (para QGIS, por exemplo).
- Fundo claro ou escuro, com o logótipo certo para cada um (botão ◐).
- O mapa está sempre orientado a norte e não muda sozinho de vista.

## Publicar no GitHub (passo a passo)

1. Em **github.com**, clique em **New repository** (botão verde ou o "+" no topo).
2. Em *Repository name* escreva `agroperit-parcelario`. Escolha **Public** e clique em **Create repository**.
3. Na página do repositório, clique em **uploading an existing file**.
4. Arraste para a janela **todo o conteúdo desta pasta** (`index.html`, `base.html`, e as pastas `css`, `js`, `assets`, mais `README.md` e `.nojekyll`). Não arraste o ZIP fechado.
5. Em baixo, clique em **Commit changes**.
6. Vá a **Settings → Pages**. Em *Build and deployment*, escolha *Deploy from a branch*, ramo **main**, pasta **/ (root)** e clique em **Save**.
7. Ao fim de 1 a 2 minutos o site fica em `https://SEU-UTILIZADOR.github.io/agroperit-parcelario/`.

Nota: na conta gratuita do GitHub o site só fica publicado a partir de um repositório **público**.

## Parcelário (base de dados)

Guarda **todos** os dados do Excel (tomador, apólice/adesão, parcelas, culturas, ha, produtividade, preço, franquias, PMI…) e os dados do iSIP/IFAP (polígono, classe, área…), cada coisa **uma só vez**.

**Como se organiza (SQLite):**

| Tabela | O que guarda |
|---|---|
| `tomador` | NIF, nome, NIFAP |
| `adesao` | apólice + nº de adesão, início, NIF tomador da apólice, referências de produtividade/preço |
| `parcela` | nº da parcela e concelho |
| `subparcela` | cada subparcela + o que vem do IFAP (polígono, classe, grau de cobertura, abandono, área) |
| `cultura` | descrições de cultura (uma vez cada) |
| `item` | o que está seguro: adesão + subparcela → cultura, ha, produtividade, preço |
| `risco`, `perfil`, `perfil_risco` | franquias, PMI e agravamentos por risco (conjuntos iguais guardados uma só vez) |
| `importacao` | registo de cada Excel importado |

**Não se guarda o que se calcula:** produção = ha × produtividade; capital seguro = produção × preço. As consultas calculam isto na hora (e batem certo com o capital do Excel).

**Importar sem duplicar:** a chave de cada coisa é natural (NIF; apólice + adesão; nº de parcela; parcela + subparcela; adesão + subparcela). Importar o mesmo Excel outra vez não muda nada; o que for novo acrescenta-se; o que mudou atualiza-se (e o ecrã mostra o que mudou). Nada é apagado.

**Consultar:** filtros por tomador (nome ou NIF), cultura, concelho e apólice; quadros "Subparcelas", "Por cultura" (produtividade média, preço médio e capital) e "Por tomador". Clicar numa cultura ou num tomador mostra as respetivas subparcelas.

**Mapa e exportação:** "Obter polígonos do IFAP" consulta o IFAP só para as subparcelas que ainda não têm polígono e guarda-os na base (não volta a consultar). Depois: mapa, KML com pontos (Google My Maps) e CSV para Excel.

**Onde ficam os dados:** no navegador do computador (compactados) e em cópias que guardar (`.sqlite.gz` compactada ou `.sqlite`). Os ficheiros `.sqlite` abrem também em QGIS ou DB Browser for SQLite. **Não coloque cópias da base no GitHub**: contêm dados pessoais.

Nota técnica: a base usa SQLite no navegador (sql.js, carregado de cdn.jsdelivr.net) e precisa de internet na primeira abertura.

## Como a importação trata os casos especiais

- **Linha `=GRUPO=`** (ex.: uma associação): não é uma subparcela. Guarda o nome e o NIF como tomador da apólice.
- **Sem nº de adesão** (apólices individuais): importa na mesma, como "sem nº" + NIF do tomador.
- **Campos em falta** (apólice, NIF ou nome): importa na mesma, com um valor "SEM …" e aviso no relatório. Só não entra a linha que não tem parcela ou subparcela (aparece no relatório com o conteúdo).
- **Subparcelas como `38.1`, `38.2`**: cada uma é guardada como linha própria; partilham o polígono da subparcela 38.
- **Mesmo nº de adesão usado por tomadores diferentes**: ficam adesões separadas ("14" e "14 · NIF") e há aviso.
- **Datas ou NIF de tomador que variam dentro da mesma adesão**: fica o valor da primeira linha, com aviso.
- **PMI**: guardado sempre em percentagem (20, 0,2 e 0,201 passam a 20; 0,05 passa a 5).
- **Idade**: guardada como texto (ex.: "15 até 25", "= 3 ANOS").

## Páginas

- **Mapa rápido**: mapa de um Excel, sem guardar nada.
- **Parcelário**: base de dados, consultas, polígonos do IFAP, KML e gestão (arquivo-morto, apagar).
- **Sinistros**: causas, percentagens apuradas, cadeia de remanescentes e direito a indemnização.

## Ecrã do Parcelário

- Mapa e tabela 50/50 por defeito, com os botões **⤢ Mapa**, **◫ 50/50** e **⤢ Tabela** para dar mais espaço a um deles.
- Quando só há um tomador (ou uma apólice, ou uma referência) nas linhas mostradas, esses dados ficam num **cabeçalho por cima da tabela** e saem das colunas (nomes longos sem truncar).
- Totais em destaque: **área segura** e **capital seguro** em cartões grandes (e subparcelas e produção segura).

## Culturas harmonizadas

"SVC: …" é **Vinha**; "Olival … (100 a 200 / 200 a 500 árvores)" é **Olival**; "Maçã" e "Maçã - taxas variáveis" são **Maçãs**; Mirtilos, Peras e Cerejas idem. A descrição original fica guardada e aparece ao passar o rato por cima. Para acrescentar um grupo, edite `js/culturas.js`.

## Sinistros (regras)

- PMI: o da causa do sinistro (tabela de cada subparcela). Se a causa ainda não estiver definida, usa-se o PMI da subparcela quando é igual em todas as causas; se for diferente, fica "Por definir".
- Dá para atribuir uma causa a todos os sinistros n.º 1 (ou 2, 3…) de uma vez.
- As linhas "Total" do Excel são saltadas.

## Referência

Cada importação tem uma referência (por defeito, o ano de início). Permite ter vários anos lado a lado e arquivar um ano inteiro.

## Gerir dados (administrador)

Arquivar (ocultar) com filtros ou por linha, restaurar, apagar de vez, e apagar tudo, tudo com efeito na nuvem. Ver o `PASSO-A-PASSO-SUPABASE.md`.

## Base partilhada online (opcional)

Para uma base partilhada por até 5 pessoas (um administrador carrega, os outros consultam), com login só por convite, siga o `PASSO-A-PASSO-SUPABASE.md`. Traz:

- `sql/supabase-setup.sql`: cria as tabelas e as regras de segurança (quem não tem login não vê nada; só o `admin` escreve).
- `js/config.js`: onde se cola o URL e a chave do Supabase. Se ficar vazio, o site funciona só no computador, como antes.
- `.github/workflows/manter-ativo.yml`: rotina que acorda a base de 2 em 2 dias para o Supabase não a pausar.

## Abrir no Google My Maps

1. Em **mymaps.google.com**, inicie sessão e clique em **Criar um novo mapa**.
2. Clique em **Importar** e escolha o ficheiro `.kml` descarregado do site.
3. Aparecem as camadas **Polígonos** e **Pontos**. Os dados do Excel e do IFAP ficam na tabela de cada elemento.

## Notas

- Os polígonos vêm do serviço público do IFAP (camada atual). Pode ter mudado desde a campanha do ficheiro.
- O serviço do IFAP pode demorar. A página repete os pedidos que falharem e tem o botão "Repetir as que falharam".
- A imagem de satélite Google é usada sem licença própria: serve para pré-análise. Para uso comercial, confirmar os termos da Google.
- O Excel é lido no próprio computador; só os números de parcela são enviados ao IFAP.
