import "dotenv/config";
import type { Client } from "@libsql/client";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { feature, point } from "@turf/helpers";
import type { Polygon, Position } from "geojson";
import { createDbClient, resolveDbConfig } from "../api/_lib/db.js";
import {
  type BBoxTuple,
  type FacilityCategory,
  validateAndNormalizePolygon,
} from "../api/_lib/geojson.js";

interface RawSubdistrictSpec {
  kode_wilayah: string;
  nama_kecamatan: string;
  kota_kab: "Kota Depok" | "Kabupaten Bogor";
  ring: Position[];
  targetCounts: Record<FacilityCategory, number>;
}

interface BuiltBoundary {
  kode_wilayah: string;
  nama_kecamatan: string;
  kota_kab: "Kota Depok" | "Kabupaten Bogor";
  luas_km2: number;
  bbox: BBoxTuple;
  geometry: Polygon;
  geojson_text: string;
  targetCounts: Record<FacilityCategory, number>;
}

interface FacilitySeedRecord {
  nama: string;
  kategori: FacilityCategory;
  sub_kategori: string;
  alamat: string;
  sumber_data: string;
  lat: number;
  lng: number;
  kode_wilayah: string;
}

/** Deterministic PRNG (Mulberry32) so repeated seeds yield identical geospatial data. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Helper to chain shared topological boundary polylines cleanly without duplicate vertices. */
function chainSeams(segments: Position[][]): Position[] {
  const ring: Position[] = [];
  for (const seg of segments) {
    for (const pt of seg) {
      const prev = ring[ring.length - 1];
      if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
        ring.push([pt[0], pt[1]]);
      }
    }
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return ring;
}

function rev(seg: Position[]): Position[] {
  return [...seg].reverse();
}

/**
 * Contiguous topological seam graph for 12 subdistricts across Kota Depok & Kabupaten Bogor.
 * All coordinates lie strictly inside lat -6.34..-6.60 and lng 106.74..106.95 (EPSG:4326).
 * Adjacent subdistricts share identical edge polylines -> zero overlaps, zero gaps.
 */
function buildSubdistrictSpecs(): RawSubdistrictSpec[] {
  // Outer rim & shared interior seams (all in GeoJSON [lng, lat] order)
  const S_CIN_N: Position[] = [
    [106.762, -6.342],
    [106.783, -6.341],
    [106.803, -6.345],
  ];
  const S_BEJ_N: Position[] = [
    [106.803, -6.345],
    [106.822, -6.344],
    [106.840, -6.347],
  ];
  const S_CIM_N: Position[] = [
    [106.840, -6.347],
    [106.869, -6.349],
    [106.898, -6.352],
  ];

  const S_CIN_W: Position[] = [
    [106.762, -6.342],
    [106.756, -6.364],
    [106.752, -6.384],
  ];
  const S_CIN_BEJ: Position[] = [
    [106.803, -6.345],
    [106.800, -6.366],
    [106.798, -6.386],
  ];
  const S_BEJ_CIM: Position[] = [
    [106.840, -6.347],
    [106.838, -6.368],
    [106.835, -6.387],
  ];
  const S_CIM_E: Position[] = [
    [106.898, -6.352],
    [106.892, -6.375],
    [106.882, -6.398],
  ];

  const S_CIN_SAW: Position[] = [
    [106.752, -6.384],
    [106.775, -6.383],
    [106.798, -6.386],
  ];
  const S_BEJ_PAN: Position[] = [
    [106.798, -6.386],
    [106.817, -6.385],
    [106.835, -6.387],
  ];
  const S_CIM_SUK: Position[] = [
    [106.835, -6.387],
    [106.859, -6.391],
    [106.882, -6.398],
  ];

  const S_SAW_W: Position[] = [
    [106.752, -6.384],
    [106.742, -6.409],
    [106.745, -6.432],
    [106.768, -6.436],
  ];
  const S_SAW_PAN: Position[] = [
    [106.798, -6.386],
    [106.796, -6.410],
    [106.798, -6.432],
  ];
  const S_PAN_SUK: Position[] = [
    [106.835, -6.387],
    [106.831, -6.410],
    [106.826, -6.433],
  ];
  const S_SUK_GP: Position[] = [
    [106.882, -6.398],
    [106.879, -6.418],
    [106.876, -6.438],
  ];

  const S_SAW_BOJ: Position[] = [
    [106.768, -6.436],
    [106.783, -6.434],
    [106.798, -6.432],
  ];
  const S_PAN_BOJ: Position[] = [
    [106.798, -6.432],
    [106.812, -6.431],
    [106.826, -6.433],
  ];
  const S_SUK_CIB: Position[] = [
    [106.826, -6.433],
    [106.852, -6.436],
    [106.876, -6.438],
  ];

  const S_GP_N_E: Position[] = [
    [106.898, -6.352],
    [106.926, -6.372],
    [106.948, -6.394],
    [106.950, -6.436],
    [106.948, -6.474],
  ];

  const S_BOJ_W: Position[] = [
    [106.768, -6.436],
    [106.763, -6.469],
    [106.766, -6.498],
    [106.784, -6.506],
  ];
  const S_BOJ_CIB: Position[] = [
    [106.826, -6.433],
    [106.821, -6.470],
    [106.818, -6.506],
  ];
  const S_CIB_GP: Position[] = [
    [106.876, -6.438],
    [106.878, -6.456],
    [106.878, -6.472],
  ];
  const S_GP_CIT: Position[] = [
    [106.878, -6.472],
    [106.914, -6.471],
    [106.948, -6.474],
  ];

  const S_BOJ_SUK: Position[] = [
    [106.784, -6.506],
    [106.801, -6.508],
    [106.818, -6.506],
  ];
  const S_CIB_SUK: Position[] = [
    [106.818, -6.506],
    [106.840, -6.514],
    [106.862, -6.520],
  ];
  const S_CIB_CIT: Position[] = [
    [106.878, -6.472],
    [106.871, -6.497],
    [106.862, -6.520],
  ];

  const S_CIT_E: Position[] = [
    [106.948, -6.474],
    [106.949, -6.505],
    [106.946, -6.534],
  ];
  const S_CIT_BM: Position[] = [
    [106.862, -6.520],
    [106.905, -6.527],
    [106.946, -6.534],
  ];

  const S_SUK_W_S: Position[] = [
    [106.784, -6.506],
    [106.780, -6.548],
    [106.784, -6.588],
    [106.819, -6.592],
    [106.854, -6.594],
  ];
  const S_SUK_BM: Position[] = [
    [106.862, -6.520],
    [106.857, -6.557],
    [106.854, -6.594],
  ];
  const S_BM_S_E: Position[] = [
    [106.854, -6.594],
    [106.902, -6.597],
    [106.944, -6.594],
    [106.946, -6.564],
    [106.946, -6.534],
  ];

  return [
    // --- Kota Depok (6 Subdistricts) ---
    {
      kode_wilayah: "32.76.09",
      nama_kecamatan: "Cinere",
      kota_kab: "Kota Depok",
      ring: chainSeams([S_CIN_W, S_CIN_SAW, rev(S_CIN_BEJ), rev(S_CIN_N)]),
      targetCounts: { faskes: 5, pendidikan: 6, transportasi: 3 }, // 14 (High)
    },
    {
      kode_wilayah: "32.76.06",
      nama_kecamatan: "Beji",
      kota_kab: "Kota Depok",
      ring: chainSeams([S_CIN_BEJ, S_BEJ_PAN, rev(S_BEJ_CIM), rev(S_BEJ_N)]),
      targetCounts: { faskes: 8, pendidikan: 9, transportasi: 6 }, // 23 (Very High)
    },
    {
      kode_wilayah: "32.76.02",
      nama_kecamatan: "Cimanggis",
      kota_kab: "Kota Depok",
      ring: chainSeams([S_BEJ_CIM, S_CIM_SUK, rev(S_CIM_E), rev(S_CIM_N)]),
      targetCounts: { faskes: 6, pendidikan: 8, transportasi: 4 }, // 18 (High)
    },
    {
      kode_wilayah: "32.76.03",
      nama_kecamatan: "Sawangan",
      kota_kab: "Kota Depok",
      ring: chainSeams([S_SAW_W, S_SAW_BOJ, rev(S_SAW_PAN), rev(S_CIN_SAW)]),
      targetCounts: { faskes: 3, pendidikan: 4, transportasi: 2 }, // 9 (Low)
    },
    {
      kode_wilayah: "32.76.01",
      nama_kecamatan: "Pancoran Mas",
      kota_kab: "Kota Depok",
      ring: chainSeams([S_SAW_PAN, S_PAN_BOJ, rev(S_PAN_SUK), rev(S_BEJ_PAN)]),
      targetCounts: { faskes: 7, pendidikan: 9, transportasi: 6 }, // 22 (Very High)
    },
    {
      kode_wilayah: "32.76.05",
      nama_kecamatan: "Sukmajaya",
      kota_kab: "Kota Depok",
      ring: chainSeams([S_PAN_SUK, S_SUK_CIB, rev(S_SUK_GP), rev(S_CIM_SUK)]),
      targetCounts: { faskes: 7, pendidikan: 8, transportasi: 5 }, // 20 (Very High)
    },

    // --- Kabupaten Bogor (6 Subdistricts) ---
    {
      kode_wilayah: "32.01.13",
      nama_kecamatan: "Bojonggede",
      kota_kab: "Kabupaten Bogor",
      ring: chainSeams([S_BOJ_W, S_BOJ_SUK, rev(S_BOJ_CIB), rev(S_PAN_BOJ), rev(S_SAW_BOJ)]),
      targetCounts: { faskes: 4, pendidikan: 6, transportasi: 3 }, // 13 (Moderate)
    },
    {
      kode_wilayah: "32.01.01",
      nama_kecamatan: "Cibinong",
      kota_kab: "Kabupaten Bogor",
      ring: chainSeams([S_BOJ_CIB, S_CIB_SUK, rev(S_CIB_CIT), rev(S_CIB_GP), rev(S_SUK_CIB)]),
      targetCounts: { faskes: 7, pendidikan: 9, transportasi: 5 }, // 21 (High)
    },
    {
      kode_wilayah: "32.01.02",
      nama_kecamatan: "Gunung Putri",
      kota_kab: "Kabupaten Bogor",
      ring: chainSeams([S_CIM_E, S_SUK_GP, S_CIB_GP, S_GP_CIT, rev(S_GP_N_E)]),
      targetCounts: { faskes: 4, pendidikan: 5, transportasi: 3 }, // 12 (Moderate)
    },
    {
      kode_wilayah: "32.01.03",
      nama_kecamatan: "Citeureup",
      kota_kab: "Kabupaten Bogor",
      ring: chainSeams([S_CIB_CIT, S_CIT_BM, rev(S_CIT_E), rev(S_GP_CIT)]),
      targetCounts: { faskes: 2, pendidikan: 3, transportasi: 2 }, // 7 (Very Low)
    },
    {
      kode_wilayah: "32.01.04",
      nama_kecamatan: "Sukaraja",
      kota_kab: "Kabupaten Bogor",
      ring: chainSeams([S_SUK_W_S, rev(S_SUK_BM), rev(S_CIB_SUK), rev(S_BOJ_SUK)]),
      targetCounts: { faskes: 3, pendidikan: 4, transportasi: 2 }, // 9 (Low)
    },
    {
      kode_wilayah: "32.01.05",
      nama_kecamatan: "Babakan Madang",
      kota_kab: "Kabupaten Bogor",
      ring: chainSeams([S_SUK_BM, S_BM_S_E, rev(S_CIT_BM)]),
      targetCounts: { faskes: 2, pendidikan: 2, transportasi: 2 }, // 6 (Very Low)
    },
  ];
}

/** Curated real-world landmarks across Kota Depok & Kabupaten Bogor (EPSG:4326). */
const CURATED_LANDMARKS: FacilitySeedRecord[] = [
  // Beji (32.76.06)
  {
    nama: "RS Universitas Indonesia (RSUI)",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Prof. Dr. Bahder Djohan, Pondok Cina, Beji",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3728,
    lng: 106.8294,
    kode_wilayah: "32.76.06",
  },
  {
    nama: "RS Graha Permata Ibu",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. K.H.M. Usman No. 168, Kukusan, Beji",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3739,
    lng: 106.8192,
    kode_wilayah: "32.76.06",
  },
  {
    nama: "Puskesmas Beji",
    kategori: "faskes",
    sub_kategori: "Puskesmas",
    alamat: "Jl. Bambon Raya No. 7B, Beji Timur",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3782,
    lng: 106.8241,
    kode_wilayah: "32.76.06",
  },
  {
    nama: "Universitas Indonesia (Kampus Depok)",
    kategori: "pendidikan",
    sub_kategori: "Perguruan Tinggi",
    alamat: "Jl. Lingkar Kampus Raya, Pondok Cina, Beji",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3606,
    lng: 106.8272,
    kode_wilayah: "32.76.06",
  },
  {
    nama: "Politeknik Negeri Jakarta (PNJ)",
    kategori: "pendidikan",
    sub_kategori: "Perguruan Tinggi",
    alamat: "Jl. Prof. Dr. G.A. Siwabessy, Kukusan, Beji",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3706,
    lng: 106.8236,
    kode_wilayah: "32.76.06",
  },
  {
    nama: "Stasiun KRL Universitas Indonesia",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Pondok Cina, Beji, Kota Depok",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3608,
    lng: 106.8318,
    kode_wilayah: "32.76.06",
  },
  {
    nama: "Stasiun KRL Pondok Cina",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Jl. Margonda Raya, Pondok Cina, Beji",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3689,
    lng: 106.8321,
    kode_wilayah: "32.76.06",
  },

  // Cinere (32.76.09)
  {
    nama: "RS Puri Cinere",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Maribaya No. 1, Pangkalan Jati, Cinere",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3498,
    lng: 106.7834,
    kode_wilayah: "32.76.09",
  },
  {
    nama: "Puskesmas Cinere",
    kategori: "faskes",
    sub_kategori: "Puskesmas",
    alamat: "Jl. Raya Cinere No. 30, Cinere",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3562,
    lng: 106.7812,
    kode_wilayah: "32.76.09",
  },
  {
    nama: "SMAN 9 Depok",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Bali Raya, Cinere, Kota Depok",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3578,
    lng: 106.7896,
    kode_wilayah: "32.76.09",
  },
  {
    nama: "Halte TransJakarta Cinere Raya",
    kategori: "transportasi",
    sub_kategori: "Halte Bus",
    alamat: "Jl. Cinere Raya, Cinere",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3541,
    lng: 106.7848,
    kode_wilayah: "32.76.09",
  },

  // Cimanggis (32.76.02)
  {
    nama: "RS Bhayangkara Brimob Kelapa Dua",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Komjen Pol. M. Jasin, Tugu, Cimanggis",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3574,
    lng: 106.8492,
    kode_wilayah: "32.76.02",
  },
  {
    nama: "RS Tugu Ibu",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Raya Bogor KM 29, Mekarsari, Cimanggis",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3698,
    lng: 106.8632,
    kode_wilayah: "32.76.02",
  },
  {
    nama: "Universitas Gunadarma Kampus E (Kelapa Dua)",
    kategori: "pendidikan",
    sub_kategori: "Perguruan Tinggi",
    alamat: "Jl. Akses UI, Kelapa Dua, Cimanggis",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3546,
    lng: 106.8442,
    kode_wilayah: "32.76.02",
  },
  {
    nama: "Halte Raya Bogor Cisalak",
    kategori: "transportasi",
    sub_kategori: "Halte Bus",
    alamat: "Jl. Raya Bogor KM 31, Cisalak Pasar, Cimanggis",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3775,
    lng: 106.8664,
    kode_wilayah: "32.76.02",
  },

  // Sawangan (32.76.03)
  {
    nama: "RSUD Khidmat Sehat Afiat (KiSA) Kota Depok",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit Daerah",
    alamat: "Jl. Raya Muchtar No. 99, Sawangan Lama",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4041,
    lng: 106.7724,
    kode_wilayah: "32.76.03",
  },
  {
    nama: "RS Permata Depok",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Raya Muchtar No. 22, Sawangan Baru",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4036,
    lng: 106.7822,
    kode_wilayah: "32.76.03",
  },
  {
    nama: "SMAN 5 Depok",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Perumahan Bukit Rivaria, Bedahan, Sawangan",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4126,
    lng: 106.7685,
    kode_wilayah: "32.76.03",
  },
  {
    nama: "Terminal Sawangan",
    kategori: "transportasi",
    sub_kategori: "Terminal Bus",
    alamat: "Jl. Raya Sawangan, Sawangan Baru",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4021,
    lng: 106.7682,
    kode_wilayah: "32.76.03",
  },

  // Pancoran Mas (32.76.01)
  {
    nama: "RS Hermina Depok",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Siliwangi No. 50, Pancoran Mas",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3992,
    lng: 106.8251,
    kode_wilayah: "32.76.01",
  },
  {
    nama: "RS Mitra Keluarga Depok",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Margonda Raya, Pancoran Mas",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3935,
    lng: 106.8246,
    kode_wilayah: "32.76.01",
  },
  {
    nama: "SMAN 1 Depok",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Nusantara Raya No. 317, Pancoran Mas",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3958,
    lng: 106.8134,
    kode_wilayah: "32.76.01",
  },
  {
    nama: "Stasiun KRL Depok Baru",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Jl. Stasiun Depok Baru, Pancoran Mas",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3911,
    lng: 106.8216,
    kode_wilayah: "32.76.01",
  },
  {
    nama: "Stasiun KRL Depok Lama",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Jl. Stasiun Depok Lama, Pancoran Mas",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4048,
    lng: 106.8172,
    kode_wilayah: "32.76.01",
  },
  {
    nama: "Terminal Terpadu Depok",
    kategori: "transportasi",
    sub_kategori: "Terminal Bus",
    alamat: "Jl. Margonda Raya No. 54, Pancoran Mas",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3906,
    lng: 106.8235,
    kode_wilayah: "32.76.01",
  },

  // Sukmajaya (32.76.05)
  {
    nama: "RS Hasanah Graha Afiah (HGA)",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Raden Saleh No. 42, Sukmajaya",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4032,
    lng: 106.8435,
    kode_wilayah: "32.76.05",
  },
  {
    nama: "RS Simpangan Depok",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Raya Bogor KM 36, Sukmajaya",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4092,
    lng: 106.8615,
    kode_wilayah: "32.76.05",
  },
  {
    nama: "SMAN 2 Depok",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Gede Raya No. 177, Abadijaya, Sukmajaya",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.3965,
    lng: 106.8424,
    kode_wilayah: "32.76.05",
  },
  {
    nama: "Terminal Tipe A Jatijajar",
    kategori: "transportasi",
    sub_kategori: "Terminal Bus",
    alamat: "Jl. Raya Bogor KM 37, Sukmajaya/Tapos Corridor",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4184,
    lng: 106.8658,
    kode_wilayah: "32.76.05",
  },

  // Bojonggede (32.01.13)
  {
    nama: "Puskesmas Bojonggede",
    kategori: "faskes",
    sub_kategori: "Puskesmas",
    alamat: "Jl. Raya Bojonggede No. 18, Bojonggede",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4892,
    lng: 106.7945,
    kode_wilayah: "32.01.13",
  },
  {
    nama: "SMAN 1 Bojonggede",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Perumahan Pura Bojonggede, Tajurhalang-Bojonggede",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4762,
    lng: 106.7874,
    kode_wilayah: "32.01.13",
  },
  {
    nama: "Stasiun KRL Bojonggede",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Jl. Raya Stasiun Bojonggede, Bojonggede",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4932,
    lng: 106.7948,
    kode_wilayah: "32.01.13",
  },
  {
    nama: "Stasiun KRL Citayam",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Jl. Raya Citayam, Bojonggede",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4492,
    lng: 106.8025,
    kode_wilayah: "32.01.13",
  },

  // Cibinong (32.01.01)
  {
    nama: "RSUD Cibinong Kabupaten Bogor",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit Daerah",
    alamat: "Jl. KSR Dadi Kusmayadi No. 27, Tengah, Cibinong",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4648,
    lng: 106.8442,
    kode_wilayah: "32.01.01",
  },
  {
    nama: "RS Sentra Medika Cibinong",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Mayor Oking Jaya Atmaja No. 9, Cibinong",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4765,
    lng: 106.8618,
    kode_wilayah: "32.01.01",
  },
  {
    nama: "SMAN 1 Cibinong",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Mayor Oking Jaya Atmaja No. 73, Cibinong",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4732,
    lng: 106.8548,
    kode_wilayah: "32.01.01",
  },
  {
    nama: "Stasiun KRL Cibinong",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Jl. Stasiun Cibinong, Pabuaran, Cibinong",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4641,
    lng: 106.8546,
    kode_wilayah: "32.01.01",
  },
  {
    nama: "Terminal Cibinong",
    kategori: "transportasi",
    sub_kategori: "Terminal Bus",
    alamat: "Jl. Raya Jakarta-Bogor, Ciriung, Cibinong",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4622,
    lng: 106.8576,
    kode_wilayah: "32.01.01",
  },

  // Gunung Putri (32.01.02)
  {
    nama: "RSIA Kenari Graha Medika",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Raya Narogong KM 16, Gunung Putri",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4188,
    lng: 106.9245,
    kode_wilayah: "32.01.02",
  },
  {
    nama: "Puskesmas Gunung Putri",
    kategori: "faskes",
    sub_kategori: "Puskesmas",
    alamat: "Jl. Mercedes Benz No. 11, Cicadas, Gunung Putri",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4422,
    lng: 106.9062,
    kode_wilayah: "32.01.02",
  },
  {
    nama: "SMAN 1 Gunung Putri",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Sanding II, Bojong Nangka, Gunung Putri",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4495,
    lng: 106.9125,
    kode_wilayah: "32.01.02",
  },
  {
    nama: "Halte Koridor Wanaherang",
    kategori: "transportasi",
    sub_kategori: "Halte Bus",
    alamat: "Jl. Raya Wanaherang, Gunung Putri",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4335,
    lng: 106.9221,
    kode_wilayah: "32.01.02",
  },

  // Citeureup (32.01.03)
  {
    nama: "RS Annisa Citeureup",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Karanggan Muda No. 2, Puspasari, Citeureup",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4875,
    lng: 106.8856,
    kode_wilayah: "32.01.03",
  },
  {
    nama: "SMAN 1 Citeureup",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Raya Tajur KM 2, Karang Asem Barat, Citeureup",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4978,
    lng: 106.8984,
    kode_wilayah: "32.01.03",
  },
  {
    nama: "Terminal Angkot Pasar Citeureup",
    kategori: "transportasi",
    sub_kategori: "Terminal Angkot",
    alamat: "Jl. Mayor Oking, Puspanegara, Citeureup",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.4912,
    lng: 106.8832,
    kode_wilayah: "32.01.03",
  },

  // Sukaraja (32.01.04)
  {
    nama: "RS Family Medical Center (FMC) Bogor",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. Raya Jakarta-Bogor KM 51, Cimandala, Sukaraja",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.5442,
    lng: 106.8265,
    kode_wilayah: "32.01.04",
  },
  {
    nama: "SMAN 1 Sukaraja",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Raya Cilebut, Cilebut Timur, Sukaraja",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.5356,
    lng: 106.8124,
    kode_wilayah: "32.01.04",
  },
  {
    nama: "Stasiun KRL Cilebut",
    kategori: "transportasi",
    sub_kategori: "Stasiun KRL",
    alamat: "Jl. Raya Stasiun Cilebut, Cilebut Barat, Sukaraja",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.5305,
    lng: 106.8012,
    kode_wilayah: "32.01.04",
  },

  // Babakan Madang (32.01.05)
  {
    nama: "RS EMC Sentul",
    kategori: "faskes",
    sub_kategori: "Rumah Sakit",
    alamat: "Jl. MH. Thamrin Kav. 57, Citaringgul, Babakan Madang",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.5648,
    lng: 106.8668,
    kode_wilayah: "32.01.05",
  },
  {
    nama: "SMAN 1 Babakan Madang",
    kategori: "pendidikan",
    sub_kategori: "SMA Negeri",
    alamat: "Jl. Babakan Madang No. 12, Babakan Madang",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.5692,
    lng: 106.8854,
    kode_wilayah: "32.01.05",
  },
  {
    nama: "Halte Transpakuan Sentul City",
    kategori: "transportasi",
    sub_kategori: "Halte Bus",
    alamat: "Jl. MH. Thamrin, Sentul City, Babakan Madang",
    sumber_data: "GeoTematik Curated Landmark",
    lat: -6.5685,
    lng: 106.8742,
    kode_wilayah: "32.01.05",
  },
];

const PROCEDURAL_TEMPLATES: Record<
  FacilityCategory,
  Array<{ prefix: string; sub_kategori: string }>
> = {
  faskes: [
    { prefix: "Puskesmas Pembantu", sub_kategori: "Puskesmas" },
    { prefix: "Klinik Pratama Medika", sub_kategori: "Klinik Pratama" },
    { prefix: "Klinik Utama Sehat", sub_kategori: "Klinik Utama" },
    { prefix: "Apotek & Klinik", sub_kategori: "Klinik" },
  ],
  pendidikan: [
    { prefix: "SDN", sub_kategori: "SD Negeri" },
    { prefix: "SMPN", sub_kategori: "SMP Negeri" },
    { prefix: "SMKN", sub_kategori: "SMK Negeri" },
    { prefix: "Madrasah Aliyah", sub_kategori: "Madrasah" },
  ],
  transportasi: [
    { prefix: "Halte Bus Koridor", sub_kategori: "Halte Bus" },
    { prefix: "Pangkalan Angkot", sub_kategori: "Simpul Angkot" },
    { prefix: "Shelter Feeder", sub_kategori: "Feeder Transit" },
  ],
};

const LAYER_METADATA_SEED = [
  {
    layer_name: "admin_boundaries",
    judul: "Batas Administrasi Kecamatan Kota Depok & Kabupaten Bogor",
    deskripsi:
      "Poligon batas wilayah administrasi 12 kecamatan di Kota Depok dan Kabupaten Bogor beserta agregasi total fasilitas dan kepadatan fasilitas per km² untuk visualisasi peta choropleth.",
    sumber: "Ina-Geoportal BIG (Referensi Skala 1:25.000) / GeoTematik Seed",
    crs: "EPSG:4326",
    skala: "1:25.000",
  },
  {
    layer_name: "faskes",
    judul: "Sebaran Fasilitas Kesehatan (Rumah Sakit, Puskesmas, Klinik)",
    deskripsi:
      "Titik lokasi fasilitas layanan kesehatan tingkat pertama dan rujukan yang digunakan untuk evaluasi cakupan pelayanan medis wilayah.",
    sumber: "OpenStreetMap Geofabrik Java & Kemenkes Referensi / GeoTematik Seed",
    crs: "EPSG:4326",
    skala: "1:25.000",
  },
  {
    layer_name: "pendidikan",
    judul: "Sebaran Fasilitas Pendidikan (SD, SMP, SMA/SMK, Perguruan Tinggi)",
    deskripsi:
      "Titik lokasi satuan pendidikan dasar, menengah, dan tinggi untuk analisis aksesibilitas pendidikan di wilayah penyangga Jabodetabek.",
    sumber: "OpenStreetMap Geofabrik Java & Kemendikbud Referensi / GeoTematik Seed",
    crs: "EPSG:4326",
    skala: "1:25.000",
  },
  {
    layer_name: "transportasi",
    judul: "Sebaran Simpul Transportasi Publik (Stasiun KRL, Terminal, Halte)",
    deskripsi:
      "Titik simpul transportasi massal termasuk stasiun commuter line, terminal bus, dan halte koridor untuk analisis jangkauan radius layanan.",
    sumber: "OpenStreetMap Geofabrik Java & Dishub Referensi / GeoTematik Seed",
    crs: "EPSG:4326",
    skala: "1:25.000",
  },
] as const;

function samplePointInsidePolygon(
  boundary: BuiltBoundary,
  rng: () => number,
): [number, number] {
  const [minLng, minLat, maxLng, maxLat] = boundary.bbox;
  const polyFeature = feature(boundary.geometry);

  for (let attempt = 0; attempt < 500; attempt += 1) {
    const lng = Number((minLng + rng() * (maxLng - minLng)).toFixed(6));
    const lat = Number((minLat + rng() * (maxLat - minLat)).toFixed(6));
    if (booleanPointInPolygon(point([lng, lat]), polyFeature)) {
      return [lng, lat];
    }
  }

  throw new Error(
    `Failed to sample valid interior point for ${boundary.kode_wilayah} (${boundary.nama_kecamatan})`,
  );
}

export interface SeedOptions {
  scaleBenchmark?: number;
  dbUrl?: string;
}

export function buildSeedDataset(scaleBenchmark = 0): {
  boundaries: BuiltBoundary[];
  facilities: FacilitySeedRecord[];
} {
  const rng = mulberry32(20261201);
  const rawSpecs = buildSubdistrictSpecs();

  const boundaries: BuiltBoundary[] = rawSpecs.map((spec) => {
    const validation = validateAndNormalizePolygon({
      type: "Polygon",
      coordinates: [spec.ring],
    });
    if (!validation.valid || validation.geometry.type !== "Polygon") {
      throw new Error(
        `Invalid seed polygon for ${spec.nama_kecamatan}: ${validation.valid ? "not Polygon" : validation.reason}`,
      );
    }
    return {
      kode_wilayah: spec.kode_wilayah,
      nama_kecamatan: spec.nama_kecamatan,
      kota_kab: spec.kota_kab,
      luas_km2: validation.luasKm2,
      bbox: validation.bbox,
      geometry: validation.geometry,
      geojson_text: JSON.stringify(validation.geometry),
      targetCounts: spec.targetCounts,
    };
  });

  const boundaryByCode = new Map(boundaries.map((b) => [b.kode_wilayah, b]));
  const facilities: FacilitySeedRecord[] = [];

  // 1. Validate & add every curated landmark strictly via booleanPointInPolygon
  for (const landmark of CURATED_LANDMARKS) {
    const boundary = boundaryByCode.get(landmark.kode_wilayah);
    if (!boundary) {
      throw new Error(`Unknown kode_wilayah in landmark: ${landmark.kode_wilayah}`);
    }
    const isInside = booleanPointInPolygon(
      point([landmark.lng, landmark.lat]),
      feature(boundary.geometry),
    );
    if (!isInside) {
      throw new Error(
        `Landmark "${landmark.nama}" (${landmark.lat}, ${landmark.lng}) fell outside ${boundary.nama_kecamatan} (${boundary.kode_wilayah})`,
      );
    }
    facilities.push(landmark);
  }

  // 2. Top up each subdistrict + category to its realistic stratified density target
  for (const boundary of boundaries) {
    for (const category of ["faskes", "pendidikan", "transportasi"] as const) {
      const existingCount = facilities.filter(
        (f) => f.kode_wilayah === boundary.kode_wilayah && f.kategori === category,
      ).length;
      const needed = Math.max(0, boundary.targetCounts[category] - existingCount);
      const templates = PROCEDURAL_TEMPLATES[category];

      for (let i = 0; i < needed; i += 1) {
        const tpl = templates[i % templates.length];
        const [lng, lat] = samplePointInsidePolygon(boundary, rng);
        const unitNumber = i + 1;
        facilities.push({
          nama: `${tpl.prefix} ${boundary.nama_kecamatan} ${unitNumber}`,
          kategori: category,
          sub_kategori: tpl.sub_kategori,
          alamat: `Jl. Lingkungan ${boundary.nama_kecamatan} No. ${10 + unitNumber * 7}, ${boundary.kota_kab}`,
          sumber_data: "GeoTematik Seed",
          lat,
          lng,
          kode_wilayah: boundary.kode_wilayah,
        });
      }
    }
  }

  // 3. Optional synthetic benchmark scaling (--scale-benchmark N)
  if (scaleBenchmark > 0) {
    const categories: FacilityCategory[] = ["faskes", "pendidikan", "transportasi"];
    for (let i = 0; i < scaleBenchmark; i += 1) {
      const boundary = boundaries[i % boundaries.length];
      const category = categories[i % categories.length];
      const tpl = PROCEDURAL_TEMPLATES[category][i % PROCEDURAL_TEMPLATES[category].length];
      const [lng, lat] = samplePointInsidePolygon(boundary, rng);
      facilities.push({
        nama: `Benchmark ${tpl.sub_kategori} #${i + 1}`,
        kategori: category,
        sub_kategori: tpl.sub_kategori,
        alamat: `Synthetic Grid ${boundary.nama_kecamatan}, ${boundary.kota_kab}`,
        sumber_data: "GeoTematik Benchmark Synthetic",
        lat,
        lng,
        kode_wilayah: boundary.kode_wilayah,
      });
    }
  }

  return { boundaries, facilities };
}

export async function seedIntoClient(
  db: Client,
  scaleBenchmark = 0,
  options: { silent?: boolean } = {},
): Promise<{
  boundariesCount: number;
  facilitiesCount: number;
  metadataCount: number;
}> {
  const { boundaries, facilities } = buildSeedDataset(scaleBenchmark);
  const nowIso = new Date().toISOString();

  // Clean transactional reset for idempotent deterministic seeding
  await db.batch(
    [
      { sql: "PRAGMA foreign_keys = ON", args: [] },
      { sql: "DELETE FROM public_facilities", args: [] },
      { sql: "DELETE FROM admin_boundaries", args: [] },
      { sql: "DELETE FROM layer_metadata", args: [] },
    ],
    "write",
  );

  // Insert 12 admin boundaries
  await db.batch(
    boundaries.map((b) => ({
      sql: `
        INSERT INTO admin_boundaries (
          kode_wilayah, nama_kecamatan, kota_kab, luas_km2,
          min_lng, min_lat, max_lng, max_lat, geojson_text, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        b.kode_wilayah,
        b.nama_kecamatan,
        b.kota_kab,
        b.luas_km2,
        b.bbox[0],
        b.bbox[1],
        b.bbox[2],
        b.bbox[3],
        b.geojson_text,
        nowIso,
      ],
    })),
    "write",
  );

  // Insert 4 BIG-aligned layer metadata records
  await db.batch(
    LAYER_METADATA_SEED.map((m) => ({
      sql: `
        INSERT INTO layer_metadata (
          layer_name, judul, deskripsi, sumber, crs, skala, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      args: [m.layer_name, m.judul, m.deskripsi, m.sumber, m.crs, m.skala, nowIso],
    })),
    "write",
  );

  // Insert facilities in chunked 500-row batch transactions
  const CHUNK_SIZE = 500;
  for (let offset = 0; offset < facilities.length; offset += CHUNK_SIZE) {
    const chunk = facilities.slice(offset, offset + CHUNK_SIZE);
    await db.batch(
      chunk.map((f) => ({
        sql: `
          INSERT INTO public_facilities (
            nama, kategori, sub_kategori, alamat, sumber_data,
            lat, lng, kode_wilayah, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        args: [
          f.nama,
          f.kategori,
          f.sub_kategori,
          f.alamat,
          f.sumber_data,
          f.lat,
          f.lng,
          f.kode_wilayah,
          nowIso,
        ],
      })),
      "write",
    );
  }

  if (!options.silent) {
    console.log(
      `[db:seed] Seeded ${boundaries.length} admin_boundaries, ${facilities.length} public_facilities, ${LAYER_METADATA_SEED.length} layer_metadata.`,
    );
    console.log("[db:seed] Subdistrict density overview:");
    for (const b of boundaries) {
      const total = facilities.filter((f) => f.kode_wilayah === b.kode_wilayah).length;
      const density = (total / b.luas_km2).toFixed(2);
      console.log(
        `  - ${b.kode_wilayah} ${b.nama_kecamatan.padEnd(15)} (${b.kota_kab.padEnd(15)}) | area=${b.luas_km2.toFixed(2).padStart(5)} km2 | facilities=${String(total).padStart(4)} | density=${density}/km2`,
      );
    }
  }

  return {
    boundariesCount: boundaries.length,
    facilitiesCount: facilities.length,
    metadataCount: LAYER_METADATA_SEED.length,
  };
}

export async function runSeed(options: SeedOptions = {}): Promise<{
  boundariesCount: number;
  facilitiesCount: number;
  metadataCount: number;
}> {
  const scaleBenchmark = options.scaleBenchmark ?? 0;
  const config = resolveDbConfig(options.dbUrl);
  const db = createDbClient(config.url, config.authToken);

  try {
    console.log(
      `[db:seed] Target database: ${config.url} (${config.mode}) | scaleBenchmark=${scaleBenchmark}`,
    );
    return await seedIntoClient(db, scaleBenchmark);
  } finally {
    db.close();
  }
}

function parseCliArgs(argv: string[]): SeedOptions {
  const options: SeedOptions = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--scale-benchmark") {
      const next = argv[i + 1];
      const parsed = Number(next);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`Invalid --scale-benchmark value: ${String(next)}`);
      }
      options.scaleBenchmark = parsed;
      i += 1;
    } else if (arg.startsWith("--scale-benchmark=")) {
      const val = arg.split("=")[1];
      const parsed = Number(val);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`Invalid --scale-benchmark value: ${String(val)}`);
      }
      options.scaleBenchmark = parsed;
    } else if (arg === "--db") {
      options.dbUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--db=")) {
      options.dbUrl = arg.slice("--db=".length);
    }
  }

  return options;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  process.argv[1].replace(/\\/g, "/").endsWith("scripts/seed.ts");

if (isDirectExecution) {
  const cliOptions = parseCliArgs(process.argv.slice(2));
  runSeed(cliOptions).catch((error: unknown) => {
    console.error("[db:seed] Seeding failed:", error);
    process.exit(1);
  });
}
