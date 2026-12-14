const uuid = { type: "string", format: "uuid" } as const;

// Pernyataan pelatih adalah kotak tersendiri (POST /dojo/declarations). Di endpoint atlet masih diterima
// (opsional) supaya klien lama tidak ditolak, tetapi tidak lagi diperiksa.
export const declarationsSchema = {
  type: "object",
  required: ["documents", "handbook", "data_accuracy"],
  additionalProperties: false,
  properties: {
    documents: { type: "boolean" },
    handbook: { type: "boolean" },
    data_accuracy: { type: "boolean" },
  },
} as const;

export const acceptDeclarationsSchema = {
  body: declarationsSchema,
} as const;

const categoriesSchema = {
  type: "array",
  minItems: 1,
  maxItems: 3,
  items: {
    type: "object",
    required: ["event_category_id", "event_class_id"],
    additionalProperties: false,
    properties: { event_category_id: uuid, event_class_id: uuid },
  },
} as const;

const fieldProps = {
  full_name: { type: "string", minLength: 1, maxLength: 150 },
  birth_date: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
  gender: { type: "integer", enum: [1, 2] },
  weight: { type: "number", exclusiveMinimum: 0, maximum: 999.99 },
  kta_number: { type: ["string", "null"], maxLength: 50 },
  tshirt_size: { type: ["string", "null"], maxLength: 10 },
  categories: categoriesSchema,
  confirmed_fee: { type: "integer", minimum: 0 },
} as const;

export const idParam = {
  type: "object",
  required: ["id"],
  properties: { id: uuid },
} as const;

// additionalProperties:false + ajv removeAdditional:false -> field asing (harga, package_id, timestamp) ditolak.
export const createAthleteSchema = {
  body: {
    type: "object",
    required: ["id", "full_name", "birth_date", "gender", "weight", "categories"],
    additionalProperties: false,
    properties: { id: uuid, ...fieldProps, declarations: declarationsSchema },
  },
} as const;

export const updateAthleteSchema = {
  params: idParam,
  body: {
    type: "object",
    required: ["version"],
    additionalProperties: false,
    properties: { version: { type: "integer", minimum: 1 }, ...fieldProps, declarations: declarationsSchema },
  },
} as const;

export const quoteAthleteSchema = {
  params: idParam,
  body: {
    type: "object",
    required: ["version"],
    additionalProperties: false,
    properties: { version: { type: "integer", minimum: 1 }, ...fieldProps },
  },
} as const;

export const deleteAthleteSchema = {
  params: idParam,
  body: {
    type: "object",
    required: ["version"],
    additionalProperties: false,
    properties: { version: { type: "integer", minimum: 1 }, declarations: declarationsSchema },
  },
} as const;
