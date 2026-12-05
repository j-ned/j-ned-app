export const PROJECT_KINDS = ['production', 'demo', 'script'] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];
export type ProjectKindFilter = ProjectKind | 'all';
export type ProjectKindCounts = Readonly<Record<ProjectKind, number>>;

export const PROJECT_PITCH_MAX_LENGTH = 160;
export const PROJECT_FACT_MAX_LENGTH = 80;
// Bornes de l'API sur les rangées « Pourquoi ces outils » et « Décisions d'architecture ».
export const TECH_CHOICE_TECHNO_MAX_LENGTH = 100;
export const TECH_CHOICE_WHY_MAX_LENGTH = 500;
export const DECISION_MAX_LENGTH = 150;
export const DECISION_RATIONALE_MAX_LENGTH = 500;

export type ProjectImage = {
  readonly id: string;
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
};

// Une écriture de galerie et la version du projet qu'elle a produite (`null` : non communiquée).
export type GalleryWrite<T> = {
  readonly result: T;
  readonly projectVersion: number | null;
};

export type TechChoice = { readonly techno: string; readonly why: string };
export type ArchitectureDecision = {
  readonly decision: string;
  readonly rationale: string;
};

export type Project = {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly category: string;
  readonly tags: readonly string[];
  readonly description: string;
  readonly image: string;
  readonly techChoices?: readonly TechChoice[];
  readonly architectureDecisions?: readonly ArchitectureDecision[];
  // `null` = lien explicitement effacé (envoyé dans le PATCH pour vider le champ) ;
  // `undefined`/absent = champ non fourni. La distinction est cruciale : JSON.stringify
  // supprime les `undefined`, donc seul `null` transmet l'intention d'effacement au backend.
  readonly liveUrl?: string | null;
  readonly repoUrl?: string | null;
  readonly repoUrlFront?: string | null;
  readonly repoUrlBack?: string | null;
  readonly featured: boolean;
  readonly order: number;
  // `null` : l'API n'a pas envoyé de nature reconnue ; elle n'est jamais déduite d'un autre champ.
  readonly kind: ProjectKind | null;
  readonly gallery: readonly ProjectImage[];
  readonly pitch: string | null;
  readonly highlight: string | null;
  readonly scope: string | null;
  readonly updatedAt: string;
  // Incrémentée par chaque écriture du projet, galerie comprise.
  readonly version: number;
};

// Payload d'écriture (create/update). `id`, `image` et `slug` sont gérés côté
// serveur : `id`/`slug` générés (slug dérivé du titre), `image` via uploadImage
// (POST /:id/image). techChoices/architectureDecisions, eux, sont éditables.
export type ProjectInput = Omit<
  Project,
  'id' | 'image' | 'slug' | 'kind' | 'gallery' | 'updatedAt' | 'version'
> & {
  readonly kind: ProjectKind;
};
