import { callMCPTool } from "../../client.js";

export type SupplierGroup = "pod" | "decoration" | "wholesale" | "custom_manufacturing";

export interface SupplierCard {
  handle: string;
  name: string;
  group?: SupplierGroup | string;
  business_country?: string | null;
  url?: string;
  [key: string]: unknown;
}

export interface SearchSuppliersInput {
  query?: string;
  group?: SupplierGroup;
  product?: string;
  method?: string;
  brand?: string;
  garment?: string;
  business_country?: string;
  ships_to?: string;
  ships_single_orders?: boolean;
  page?: number;
  limit?: number;
}

export interface SearchSuppliersResponse {
  suppliers: SupplierCard[];
  count: number;
  total: number;
  page: number;
  has_more: boolean;
  disclaimer: string;
}

export interface SupplierProfile {
  handle: string;
  name: string;
  intro?: string;
  display?: Record<string, unknown>;
  brands?: Array<Record<string, unknown>>;
  offers?: Array<Record<string, unknown>>;
  facilities?: Array<Record<string, unknown>>;
  network?: Record<string, unknown>;
  on_vaybel?: Record<string, unknown> | null;
  sources?: Array<Record<string, unknown>>;
  website?: string | null;
  links?: Record<string, string>;
  disclaimer?: string;
  [key: string]: unknown;
}

export interface GarmentSupplierRow {
  handle: string;
  name: string;
  url: string;
  business_country: string | null;
  basis: "catalog" | "offer" | "brand" | string;
  relationship: "makes" | "stocks" | "prints" | "routes" | "prints_on" | "offer" | string;
  price: {
    amount: number | string;
    currency: string;
    unit: string;
    includes: string;
    product: string;
  } | null;
}

export interface GarmentSupplierBucket {
  total: number;
  suppliers: GarmentSupplierRow[];
}

export interface GarmentSuppliersResponse {
  garment: {
    slug: string;
    name: string;
    brand: string;
    style_code: string;
    url: string;
  };
  made_by: GarmentSupplierBucket;
  buy_the_blank: GarmentSupplierBucket;
  printed_by: GarmentSupplierBucket;
  disclaimer: string;
}

export function searchSuppliers(input: SearchSuppliersInput = {}): Promise<SearchSuppliersResponse> {
  return callMCPTool<SearchSuppliersResponse>("suppliers.search", input);
}

export function getSupplier(handle: string): Promise<{ supplier: SupplierProfile }> {
  return callMCPTool<{ supplier: SupplierProfile }>("suppliers.get", { handle });
}

// Compare two to four distinct supplier handles side by side. The directory never ranks suppliers.
export function compareSuppliers(
  handles: string[],
): Promise<{ suppliers: SupplierProfile[]; ranking: null }> {
  return callMCPTool<{ suppliers: SupplierProfile[]; ranking: null }>("suppliers.compare", {
    handles,
  });
}

// `garment` is a Blank Library slug (`research.slug` from catalog.list_blanks).
export function suppliersForGarment(garment: string): Promise<GarmentSuppliersResponse> {
  return callMCPTool<GarmentSuppliersResponse>("suppliers.for_garment", { garment });
}
