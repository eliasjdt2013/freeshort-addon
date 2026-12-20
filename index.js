const { addonBuilder, serveHTTP } = require("stremio-addon-sdk");
const axios = require("axios");
const cheerio = require("cheerio");

const BASE_URL = "https://freeshort.app";

const manifest = {
    id: "community.freeshort.nuvio",
    version: "1.0.0",
    name: "FreeShort",
    description: "Tonton drama pendek FreeShort di Nuvio",
    resources: ["catalog", "meta", "stream"],
    types: ["series"],
    catalogs: [
        {
            type: "series",
            id: "freeshort_home",
            name: "FreeShort Drama"
        }
    ],
    idPrefixes: ["fs_"]
};

const builder = new addonBuilder(manifest);

// 1. Senarai Drama (Catalog)
builder.defineCatalogHandler(async ({ type, id }) => {
    if (type === "series" && id === "freeshort_home") {
        try {
            const { data } = await axios.get(BASE_URL, {
                headers: { "User-Agent": "Mozilla/5.0" }
            });
            const $ = cheerio.load(data);
            const metas = [];

            $("a").each((_, el) => {
                const href = $(el).attr("href");
                const img = $(el).find("img").attr("src");
                const title = $(el).find("img").attr("alt") || $(el).text().trim();

                if (href && img && title && href.startsWith("/") && href.length > 2) {
                    const cleanId = "fs_" + Buffer.from(href).toString("base64url");
                    if (!metas.some(m => m.id === cleanId)) {
                        metas.push({
                            id: cleanId,
                            type: "series",
                            name: title.replace(/\d+\s*EP/gi, "").trim(),
                            poster: img.startsWith("http") ? img : `${BASE_URL}${img}`
                        });
                    }
                }
            });

            return { metas: metas.slice(0, 40) };
        } catch (e) {
            return { metas: [] };
        }
    }
    return { metas: [] };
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

        // Jana 50 episod asas (boleh dilaraskan mengikut laman)
        const videos = [];
        for (let i = 1; i <= 50; i++) {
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

        // Cari pautan .m3u8 atau .mp4 dalam kod sumber halaman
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
