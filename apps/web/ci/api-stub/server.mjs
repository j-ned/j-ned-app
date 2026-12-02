// Doublure HTTP de l'API pour la smoke CI et les preuves locales (zéro dépendance). Les fixtures
// sont relues à chaque requête : modifier un fichier équivaut à une écriture admin.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const PORT = Number(process.env.PORT ?? 3000);
const FIXTURES_DIR = process.env.FIXTURES_DIR ?? join(import.meta.dirname, 'fixtures');

const readFixture = async (name) =>
  JSON.parse(await readFile(join(FIXTURES_DIR, `${name}.json`), 'utf8'));

// Fichier de stockage factice : seuls son type et sa taille comptent (enclosure RSS, HEAD).
const STORAGE_FILE = { type: 'image/jpeg', bytes: Buffer.from('stub-image') };

const bySlugOrId = (key) => (row) => row.slug === key || row.id === key;

// Preuves locales de l'admin : `STUB_ADMIN_SESSION=1` fait répondre `/auth/me` (aucun mot de passe,
// la session ne s'ouvre qu'avec l'indice `auth:session` posé dans le navigateur).
const ADMIN_SESSION = process.env.STUB_ADMIN_SESSION === '1';
const STUB_ADMIN = { id: 'stub-admin', email: 'admin@stub.test', isTwoFactorEnabled: false };

// 2FA de l'admin factice : de quoi parcourir l'écran Sécurité (QR, puis codes de secours), sans
// secret réel ni vérification de code.
const STUB_TOTP = {
  secret: 'STUBSECRETSTUBSECRET',
  qrCodeDataUrl:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
};
const STUB_BACKUP_CODES = Array.from({ length: 10 }, (_, i) => `stub-000${i}`);

// Un `PUT /api/profile` est gardé en mémoire : la fixture sur disque reste la ligne de base.
let savedProfile = null;
const readProfile = async () => savedProfile ?? readFixture('profile');

async function replaceProfile({ version, ...content }) {
  const current = await readProfile();
  if (version !== current.version) {
    return [409, { statusCode: 409, message: 'Le parcours a changé : version périmée' }];
  }
  savedProfile = {
    ...current,
    ...content,
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
  };
  return [200, savedProfile];
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

const readJson = async (req) => JSON.parse((await readBody(req)).toString('utf8'));

// Le dernier portrait reçu est servi tel quel sous une clé neuve, comme le ferait le stockage.
let portraitFile = null;
let portraitUploads = 0;

function filePart(body, contentType) {
  const boundary = /boundary=(.+)$/.exec(contentType ?? '')?.[1];
  const start = body.indexOf('name="file"');
  if (!boundary || start === -1) return null;
  const headersEnd = body.indexOf('\r\n\r\n', start);
  const type = /Content-Type: (.+)/i.exec(body.subarray(start, headersEnd).toString())?.[1].trim();
  const end = body.indexOf(`\r\n--${boundary}`, headersEnd);
  return { type: type ?? 'application/octet-stream', bytes: body.subarray(headersEnd + 4, end) };
}

async function replacePortrait(req) {
  const file = filePart(await readBody(req), req.headers['content-type']);
  if (!file) return [422, { statusCode: 422, message: 'File is required' }];
  portraitUploads += 1;
  portraitFile = {
    ...file,
    key: `/storage/portfolio-storage/profile/portrait-stub${portraitUploads}.avif`,
  };
  savedProfile = { ...(await readProfile()), portrait: portraitFile.key };
  return [200, savedProfile];
}

async function removePortrait() {
  portraitFile = null;
  savedProfile = { ...(await readProfile()), portrait: null };
  return [204, null];
}

// Comme l'API (`apps/api/src/blog`) : chaque article porte le nombre de mots de son corps, et la liste
// publique ne joint le corps que sur `?include=content` (flux RSS).
const countWords = (markdown) => markdown.split(/\s+/).filter(Boolean).length;
const readPosts = async () =>
  (await readFixture('blog-posts')).map((post) => ({
    ...post,
    wordCount: countWords(post.contentMarkdown),
  }));
const withoutBody = ({ contentMarkdown: _body, ...summary }) => summary;

// Lectures de l'admin, testées avant l'expression du slug d'article (`/blog/posts/admin` n'en est pas un).
// Un `POST /api/contact/messages` est gardé en mémoire, non lu, en tête de la boîte de réception.
let receivedMessages = [];
const readMessages = async () => [...receivedMessages, ...(await readFixture('contact-messages'))];

async function receiveMessage(req) {
  const { name, email, subject, message } = await readJson(req);
  const received = {
    id: 1000 + receivedMessages.length,
    name,
    email,
    subject,
    message,
    read: false,
    createdAt: new Date().toISOString(),
  };
  receivedMessages = [received, ...receivedMessages];
  return [201, received];
}

async function readAdmin(pathname, searchParams) {
  if (pathname === '/api/blog/posts/admin') return [200, (await readPosts()).map(withoutBody)];
  const adminPost = pathname.match(/^\/api\/blog\/posts\/admin\/([^/]+)$/);
  if (adminPost) {
    const found = (await readPosts()).find(bySlugOrId(adminPost[1]));
    return found ? [200, found] : [404, { message: 'Not Found' }];
  }
  if (pathname === '/api/contact/messages') {
    return [200, { data: await readMessages() }];
  }
  if (pathname === '/api/contact/messages/unread-count') {
    const messages = await readMessages();
    return [200, { count: messages.filter((message) => !message.read).length }];
  }
  if (pathname === '/api/blog/comments') {
    // Comme l'API : statut facultatif, du plus récent au plus ancien, 10 par page par défaut.
    const status = searchParams.get('status');
    const page = Number(searchParams.get('page') ?? 1);
    const limit = Number(searchParams.get('limit') ?? 10);
    const matching = (await readFixture('admin-comments')).filter(
      (comment) => status === null || comment.status === status,
    );
    const data = matching.slice((page - 1) * limit, page * limit);
    return [200, { data, total: matching.length, page, limit }];
  }
  if (pathname === '/api/blog/comments/pending-count') {
    const comments = await readFixture('admin-comments');
    return [200, { count: comments.filter((comment) => comment.status === 'pending').length }];
  }
  if (pathname === '/api/auth/login-events') {
    // Total au-delà d'une page : l'audit d'accessibilité voit aussi le pagineur.
    const page = Number(searchParams.get('page') ?? 1);
    const limit = Number(searchParams.get('limit') ?? 25);
    return [200, { data: await readFixture('login-events'), total: 60, page, limit }];
  }
  const stats = pathname.match(/^\/api\/analytics\/stats\/([a-z-]+)$/);
  if (!stats) return null;
  const segment = (await readFixture('analytics-stats'))[stats[1]];
  // `metrics` et `event-counts` sont indexés par le paramètre `type` de la requête.
  const type = searchParams.get('type');
  const body = type === null ? segment : segment?.[type];
  return body === undefined ? [404, { message: 'Not Found' }] : [200, body];
}

const COMMENTS_PATH = /^\/api\/blog\/posts\/([^/]+)\/comments$/;

const isPublished = async (slug) =>
  (await readPosts()).some((post) => post.slug === slug && post.status === 'published');

// Comme l'API : commentaires publiés d'un article publié, du plus ancien au plus récent, sans e-mail.
async function readComments(slug, searchParams) {
  if (!(await isPublished(slug)))
    return [404, { statusCode: 404, message: 'Article introuvable.' }];
  const page = Number(searchParams.get('page') ?? 1);
  const limit = Math.min(Number(searchParams.get('limit') ?? 10), 100);
  const comments = (await readFixture('blog-comments'))[slug] ?? [];
  const data = comments.slice((page - 1) * limit, page * limit);
  return [200, { data, total: comments.length, page, limit }];
}

// Refus que l'API peut opposer, déclenchés par le nom saisi (`stub-429`…) pour les preuves locales.
const STUB_REFUSALS = {
  400: 'Ton nom doit compter entre 2 et 80 caractères.',
  404: 'Commentaire introuvable.',
  409: 'On ne répond pas à une réponse.',
  429: 'Trop de requêtes, réessaie plus tard.',
  503: 'Les commentaires sont momentanément fermés.',
};

async function submitComment(slug, req) {
  if (!(await isPublished(slug)))
    return [404, { statusCode: 404, message: 'Article introuvable.' }];
  const { name } = await readJson(req);
  const refusal = /^stub-(\d{3})$/.exec(String(name ?? ''))?.[1];
  if (refusal && refusal in STUB_REFUSALS) {
    return [Number(refusal), { statusCode: Number(refusal), message: STUB_REFUSALS[refusal] }];
  }
  // Comme l'API : l'identifiant du commentaire en attente, jamais stocké ici.
  return [202, { id: randomUUID() }];
}

async function route(req, pathname, searchParams) {
  const { method } = req;
  if (method === 'POST' && pathname === '/api/analytics/track') return [204, null];
  const comments = COMMENTS_PATH.exec(pathname);
  if (comments && method === 'POST') return submitComment(comments[1], req);
  if (comments && method === 'GET') return readComments(comments[1], searchParams);
  if (method === 'POST' && pathname === '/api/contact/messages') return receiveMessage(req);
  if (method === 'PUT' && pathname === '/api/profile') return replaceProfile(await readJson(req));
  if (method === 'POST' && pathname === '/api/profile/portrait') return replacePortrait(req);
  if (method === 'DELETE' && pathname === '/api/profile/portrait') return removePortrait();
  if (ADMIN_SESSION && method === 'GET' && pathname === '/api/auth/me') return [200, STUB_ADMIN];
  if (ADMIN_SESSION && method === 'POST' && pathname === '/api/auth/2fa/generate') {
    return [200, STUB_TOTP];
  }
  if (ADMIN_SESSION && method === 'POST' && pathname === '/api/auth/2fa/enable') {
    return [200, { backupCodes: STUB_BACKUP_CODES }];
  }
  if (method !== 'GET' && method !== 'HEAD') return [405, { message: 'Method Not Allowed' }];

  if (ADMIN_SESSION) {
    const adminRead = await readAdmin(pathname, searchParams);
    if (adminRead) return adminRead;
  }

  if (pathname === '/api/projects') return [200, await readFixture('projects')];
  if (pathname === '/api/blog/posts') {
    const published = (await readPosts()).filter((post) => post.status === 'published');
    return [
      200,
      searchParams.get('include') === 'content' ? published : published.map(withoutBody),
    ];
  }
  if (pathname === '/api/cv') return [200, await readFixture('cv')];
  if (pathname === '/api/profile') return [200, await readProfile()];
  if (portraitFile && pathname === `/api${portraitFile.key}`) return [200, portraitFile];
  if (pathname.startsWith('/api/storage/')) return [200, STORAGE_FILE];

  const project = pathname.match(/^\/api\/projects\/([^/]+)$/);
  if (project) {
    const found = (await readFixture('projects')).find(bySlugOrId(project[1]));
    return found ? [200, found] : [404, { message: 'Not Found' }];
  }
  const post = pathname.match(/^\/api\/blog\/posts\/([^/]+)$/);
  if (post) {
    const found = (await readPosts()).find(bySlugOrId(post[1]));
    return found ? [200, found] : [404, { message: 'Not Found' }];
  }
  return [404, { message: 'Not Found' }];
}

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://stub');
  console.log(`${req.method} ${req.url} xff=${req.headers['x-forwarded-for'] ?? '-'}`);
  try {
    const [status, body] = await route(req, pathname, searchParams);
    if (body === null) {
      res.writeHead(status).end();
      return;
    }
    if (Buffer.isBuffer(body.bytes)) {
      res.writeHead(status, { 'Content-Type': body.type, 'Content-Length': body.bytes.length });
      res.end(req.method === 'HEAD' ? undefined : body.bytes);
      return;
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  } catch (error) {
    console.error(error);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ message: 'Stub fixture error' }));
  }
}).listen(PORT, () => console.log(`api-stub listening on :${PORT}, fixtures ${FIXTURES_DIR}`));
