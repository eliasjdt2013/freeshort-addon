const { addonBuilder, serveHTTP } = require("stremio-addon-sdk");
const axios = require("axios");
const cheerio = require("cheerio");

const BASE_URL = "https://freeshort.app";

const manifest = {
    id: "community.freeshort.nuvio",
    version: "1.1.0",
    name: "FreeShort",
    description: "Tonton drama pendek FreeShort di Nuvio",
    resources: ["catalog", "meta", "stream"],
    types: ["series"],
    catalogs: [
        {
            type: "series",
            id: "freeshort_all",
            name: "FreeShort Semua Drama",
            extra: [{ name: "search", isRequired: false }]
        },
        {
            type: "series",
            id: "freeshort_hot",
            name: "FreeShort Hot & Popular"
        },
        {
            type: "series",
            id: "freeshort_new",
            name: "FreeShort Terbaharu"
        }
    ],
    idPrefixes: ["fs_"]
};

const builder = new addonBuilder(manifest);

// Fungsi pembantu untuk mengambil semua pautan drama daripada satu atau lebih halaman
async function scrapeDramas(urls) {
    const metas = [];
    const seenIds = new Set();

    for (const url of urls) {
        try {
            const { data } = await axios.get(url, {
                headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
                timeout: 10000
            });
            const $ = cheerio.load(data);

            $("a").each((_, el) => {
                const href = $(el).attr("href");
                const imgEl = $(el).find("img");
                const img = imgEl.attr("src") || imgEl.attr("data-src");
                let title = imgEl.attr("alt") || $(el).find("h3, h4, p, span").first().text().trim() || $(el).text().trim();

                // Tapis hanya pautan drama (elak pautan menu seperti /genres, /about, dll.)
                const ignoredPaths = ["/", "/hot", "/new", "/genres", "/actors", "/about", "/pricing", "/terms", "/privacy", "/dmca", "/contact"];
                if (
                    href &&
                    img &&
                    title &&
                    href.startsWith("/") &&
                    !ignoredPaths.includes(href.toLowerCase()) &&
                    !href.startsWith("/genres/")
                ) {
                    title = title.replace(/\d+\s*EP/gi, "").replace(/^\d+\s+/, "").trim();
                    const cleanId = "fs_" + Buffer.from(href).toString("base64url");

                    if (title.length > 1 && !seenIds.has(cleanId)) {
                        seenIds.add(cleanId);
                        metas.push({
                            id: cleanId,
                            type: "series",
                            name: title,
                            poster: img.startsWith("http") ? img : `${BASE_URL}${img}`
                        });
                    }
                }
            });
        } catch (e) {
            console.error(`Gagal muat ${url}:`, e.message);
        }
    }
    return metas;
}

// 1. Senarai Drama (Catalog) + Carian (Search)
builder.defineCatalogHandler(async ({ type, id, extra }) => {
    if (type !== "series") return { metas: [] };

    let targetUrls = [`${BASE_URL}/`, `${BASE_URL}/hot`, `${BASE_URL}/new`];

    if (id === "freeshort_hot") {
        targetUrls = [`${BASE_URL}/hot`, `${BASE_URL}/`];
    } else if (id === "freeshort_new") {
        targetUrls = [`${BASE_URL}/new`, `${BASE_URL}/`];
    }

    let metas = await scrapeDramas(targetUrls);

    // Sokongan carian tajuk drama dalam Nuvio
    if (extra && extra.search) {
        const keyword = extra.search.toLowerCase();
        metas = metas.filter(m => m.name.toLowerCase().includes(keyword));
    }

    return { metas };
});

// 2. Senarai Episod (Meta)
builder.defineMetaHandler(async ({ id }) => {
    try {
        const path = Buffer.from(id.replace("fs_", ""), "base64url").toString("utf8");
        const { data } = await axios.get(`${BASE_URL}${path}`, {
            headers: { "User-Agent": "Mozilla/5.0" }
        });
        const $ = cheerio.load(data);
        const title = $("h1").first().text().trim() || "Drama FreeShort";
        const poster = $("img").first().attr("src") || "";

        // Cuba kesan jumlah episod sebenar daripada teks halaman (contoh: "69 EP")
        const epMatch = data.match(/(\d+)\s*EP/i);
        const totalEps = epMatch ? Math.min(parseInt(epMatch[1], 10), 120) : 60;

        const videos = [];
        for (let i = 1; i <= totalEps; i++) {
            videos.push({
                id: `${id}:${i}`,
                title: `Episod ${i}`,
                season: 1,
                episode: i
            });
        }

        return {
            meta: {
                id,
                type: "series",
                name: title,
                poster: poster.startsWith("http") ? poster : `${BASE_URL}${poster}`,
                videos
            }
        };
    } catch (e) {
        return { meta: null };
    }
});

// 3. Pautan Video (Stream)
builder.defineStreamHandler(async ({ id }) => {
    try {
        const [encodedPath, ep] = id.split(":");
        const path = Buffer.from(encodedPath.replace("fs_", ""), "base64url").toString("utf8");
        const { data } = await axios.get(`${BASE_URL}${path}`, {
            headers: { "User-Agent": "Mozilla/5.0" }
        });

        const m3u8Match = data.match(/https?:\/\/[^"'\s]+\.m3u8[^"'\s]*/);
        const mp4Match = data.match(/https?:\/\/[^"'\s]+\.mp4[^"'\s]*/);
        const streamUrl = m3u8Match ? m3u8Match[0] : (mp4Match ? mp4Match[0] : null);

        if (streamUrl) {
            return {
                streams: [{ title: `FreeShort - Episod ${ep}`, url: streamUrl }]
            };
        }
    } catch (e) {}

    return { streams: [] };
});

const port = process.env.PORT || 7000;
serveHTTP(builder.getInterface(), { port });
