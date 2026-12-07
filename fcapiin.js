(function() {
        const M3U_API = "https://raw.githubusercontent.com/ARYANBHAIcool/ascode/main/data/fancode.m3u";
        const JSON_API = "https://raw.githubusercontent.com/ARYANBHAIcool/ascode/main/data/fancode.json";
        const BACKUP_M3U_API = "https://raw.githubusercontent.com/doctor-8trange/zyphx8/refs/heads/main/data/fancode.m3u";
        const BACKUP_JSON_API = "https://raw.githubusercontent.com/drmlive/fancode-live-events/main/fancode.json";
        const FALLBACK_IMG = "https://www.fancode.com/skillup-uploads/cms-media/Cricket_Fallback_Old_match-card.jpg";
        
        let allMatches = [], currentFilter = "ALL", searchQuery = "", currentMatch = null, currentQuality = null;
        let selectedStreamUrl = "", selectedRawUrl = "", hlsInstance = null;

        function esc(s) { 
            return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"); 
        }

        function cleanStreamUrl(value) {
            return String(value || "").trim().split("|")[0].trim().replace(/[,\s]+$/g, "");
        }

        

        var PROXIES = [
            "https://stream-through-spark.lovable.app/api/proxy?u=",
            "https://asp1.lovable.app/api/proxy?u="
        ];
        var currentProxyIdx = 0;

        function isValidStreamUrl(u) {
            var s = cleanStreamUrl(u);
            if (!s || !/^https?:\/\//i.test(s)) return false;
            if (/unavailable|null|undefined/i.test(s)) return false;
            return isUrlNotExpired(s);
        }

        function isDirectCorsHost(u) {
            return /in-mc-vod\.fancode\.com|dai-fancode\.pages\.dev/i.test(String(u || ""));
        }

        function unwrapProxiedUrl(u) {
            var cur = cleanStreamUrl(u);
            var guard = 0;
            while (guard++ < 4 && cur) {
                var m = cur.match(/https?:\/\/[^/]+(?:\/api)?(?:\/public)?\/(?:proxy|px)(?:\/[^?]*)?\?(?:u|url)=(.+)$/i);
                if (!m) break;
                try {
                    cur = cleanStreamUrl(decodeURIComponent(m[1]));
                } catch (_) {
                    cur = cleanStreamUrl(m[1]);
                }
            }
            return cur;
        }

        function toProxiedUrl(u, pIdx) {
            if (!u) return "";
            var clean = unwrapProxiedUrl(u);
            var px = PROXIES[typeof pIdx === 'number' ? pIdx : currentProxyIdx] || PROXIES[0];
            return px + encodeURIComponent(clean);
        }
function cleanCategory(cat) {
            if (!cat) return 'Sports';
            var c = String(cat).replace(/^fancode-/i, '').trim();
            if (!c) return 'Sports';
            return c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();
        }

        function parseFanCodeDate(str) {
            if (!str || typeof str !== 'string') return null;
            if (str.toLowerCase().includes('live')) return 'LIVE';
            var m = str.match(/(\d+):(\d+):(\d+)\s*(AM|PM)\s*(\d+)-(\d+)-(\d+)/i);
            if (!m) return null;
            var hh = parseInt(m[1], 10), mm = parseInt(m[2], 10), ss = parseInt(m[3], 10);
            var ap = m[4].toUpperCase();
            var day = parseInt(m[5], 10), mon = parseInt(m[6], 10), yr = parseInt(m[7], 10);
            if (ap === 'PM' && hh < 12) hh += 12;
            if (ap === 'AM' && hh === 12) hh = 0;
            return new Date(Date.UTC(yr, mon - 1, day, hh - 5, mm - 30, ss));
        }

        function formatIstDateKey(d) {
            return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
        }

        function formatMatchTime(dateStr, isLive) {
            if (isLive) return '🔴 Live Now';
            var d = parseFanCodeDate(dateStr);
            if (!d || d === 'LIVE') return isLive ? '🔴 Live Now' : (dateStr || 'Starting Soon');
            
            var now = new Date();
            var istOptions = { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true };
            var timeFormatted = d.toLocaleTimeString('en-US', istOptions);
            
            var dKey = formatIstDateKey(d);
            var todayKey = formatIstDateKey(now);
            var tomorrowKey = formatIstDateKey(new Date(now.getTime() + 24 * 3600 * 1000));
            
            if (dKey === todayKey) return 'Today at ' + timeFormatted + ' IST';
            if (dKey === tomorrowKey) return 'Tomorrow at ' + timeFormatted + ' IST';
            
            var day = new Intl.DateTimeFormat('en-US', { day: '2-digit', timeZone: 'Asia/Kolkata' }).format(d);
            var month = d.toLocaleString('en-US', { month: 'short', timeZone: 'Asia/Kolkata' });
            return day + ' ' + month + ', ' + timeFormatted + ' IST';
        }

        function dedup(arr) {
            const seen = new Set();
            return arr.filter(m => { 
                const baseId = String(m.match_id || "").split("_")[0].toLowerCase();
                const k = baseId + "_" + (m.language || ""); 
                if(seen.has(k)) return false; 
                seen.add(k); 
                return true; 
            });
        }

        function findMatchById(id) {
            if (!id) return null;
            const target = String(id).trim().toLowerCase();
            const targetBase = target.split("_")[0];
            return allMatches.find(m => {
                const cur = String(m.match_id || "").trim().toLowerCase();
                if (cur === target) return true;
                const curBase = cur.split("_")[0];
                return curBase === targetBase || cur === targetBase || curBase === target;
            });
        }

        function decodeHex(hex) {
            if (!hex) return "";
            var str = "";
            for (var i = 0; i < hex.length; i += 2) {
                str += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
            }
            return str;
        }

        function isUrlNotExpired(url) {
            var m = String(url || "").match(/Expires=(\d+)/i);
            if (!m) return true;
            var exp = parseInt(m[1], 10);
            return !exp || (exp * 1000 > Date.now() + 60000);
        }

        function extractM3u8Qualities(text, baseStream) {
            if (!text) return [];
            var lines = text.split("\n");
            var list = [];
            var seen = {};
            for (var i = 0; i < lines.length; i++) {
                if (lines[i].includes("RESOLUTION=")) {
                    var resPart = lines[i].split("RESOLUTION=")[1].split(",")[0];
                    var height = resPart.split("x")[1];
                    var nextLine = "";
                    for (var j = i + 1; j < lines.length; j++) {
                        var candidate = lines[j].trim();
                        if (candidate && !candidate.startsWith("#")) {
                            nextLine = candidate;
                            break;
                        }
                    }
                    var streamUrl = cleanStreamUrl(nextLine);
                    if (streamUrl && !streamUrl.startsWith("http") && baseStream) {
                        try {
                            var baseUrl = new URL(baseStream);
                            var pathDir = baseUrl.pathname.substring(0, baseUrl.pathname.lastIndexOf("/") + 1);
                            streamUrl = baseUrl.origin + pathDir + streamUrl;
                        } catch (_) {}
                    }
                    var resLabel = height + "p";
                    if (streamUrl && streamUrl.startsWith("http") && !seen[resLabel]) {
                        seen[resLabel] = true;
                        list.push({ res: resLabel, url: cleanStreamUrl(streamUrl), isHd: parseInt(height) >= 720, targetRes: resLabel });
                    }
                }
            }
            return list;
        }

        function hasStream(m) {
            if (!m) return false;
            if (isValidStreamUrl(m.dai_url) || isValidStreamUrl(m.adfree_url) || isValidStreamUrl(m.stream_url)) return true;
            if (m.STREAMING_CDN && isValidStreamUrl(m.STREAMING_CDN.Primary_Playback_URL)) return true;
            if (m.streams && (isValidStreamUrl(m.streams.primary) || isValidStreamUrl(m.streams.fancode_cdn))) return true;
            if (m.master_m3u8 && m.master_m3u8.includes("#EXT-X-STREAM-INF")) return true;
            if (m.google_m3u8_hex) {
                const decoded = decodeHex(m.google_m3u8_hex);
                const firstUrl = (decoded.split("\n").find(l => l.trim().startsWith("http")) || "").trim();
                if (firstUrl && isValidStreamUrl(firstUrl)) return true;
            }
            if (Array.isArray(m.auto_streams) && m.auto_streams.length > 0 && m.auto_streams[0].auto) return true;
            if (m.auto_streams && typeof m.auto_streams === "object" && !Array.isArray(m.auto_streams)) {
                for (const k of Object.keys(m.auto_streams)) {
                    const s = m.auto_streams[k] && m.auto_streams[k].streams;
                    if (s && Object.values(s).some(u => isValidStreamUrl(u))) return true;
                }
            }
            return false;
        }

        function parseQualities(m) {
            const standardRes = ["1080p", "720p", "540p", "480p", "360p", "240p"];
            const kajjuStreams = (m.streams && typeof m.streams === "object") ? m.streams : {};
            const autoStreamsMap = (m.auto_streams && typeof m.auto_streams === "object" && !Array.isArray(m.auto_streams)) ? m.auto_streams : {};
            const autoLangKey = Object.keys(autoStreamsMap).find(k => m.language && k.toLowerCase().includes(String(m.language).toLowerCase().slice(0, 3))) || Object.keys(autoStreamsMap)[0];
            const autoLangStreams = (autoLangKey && autoStreamsMap[autoLangKey] && autoStreamsMap[autoLangKey].streams) ? autoStreamsMap[autoLangKey].streams : {};
            const baseStream = [
                m.dai_url,
                m.adfree_url,
                m.stream_url,
                kajjuStreams.primary,
                autoLangStreams["1080p"],
                autoLangStreams["720p"],
                kajjuStreams.fancode_cdn
            ].map(cleanStreamUrl).find(u => isValidStreamUrl(u)) || "";

            // 1. Check DRM first
            const cdn = m.STREAMING_CDN || {};
            if (cdn.is_drm && cdn.drm && cdn.drm.clearkey) {
                const [kid, key] = cdn.drm.clearkey.split(":");
                const url = cleanStreamUrl(cdn.Primary_Playback_URL || baseStream || "");
                if (url) {
                    const qualities = [];
                    standardRes.forEach(r => {
                        qualities.push({ res: r, url: url, isHd: parseInt(r) >= 720, targetRes: r, isDrm: true, kid: kid, key: key });
                    });
                    qualities.push({ res: "Auto", url: url, isHd: false, targetRes: "Auto", isDrm: true, kid: kid, key: key });
                    return qualities;
                }
            } else if (baseStream && baseStream.indexOf(".mpd") !== -1) {
                const kid = m.kid || "";
                const key = m.key || "";
                const qualities = [];
                standardRes.forEach(r => {
                    qualities.push({ res: r, url: baseStream, isHd: parseInt(r) >= 720, targetRes: r, isDrm: true, kid: kid, key: key });
                });
                qualities.push({ res: "Auto", url: baseStream, isHd: false, targetRes: "Auto", isDrm: true, kid: kid, key: key });
                return qualities;
            }

            // 2. Check google_m3u8_hex / m3u8_hex AND resolved M3U master playlist
            const hexData = m.google_m3u8_hex || m.m3u8_hex || m.hex || "";
            const hexQualities = hexData ? extractM3u8Qualities(decodeHex(hexData), cleanStreamUrl(m.json_dai_url || baseStream)) : [];
            const m3uQualities = m.master_m3u8 ? extractM3u8Qualities(m.master_m3u8, baseStream) : [];

            const autoObjList = [];
            standardRes.forEach(r => {
                if (autoLangStreams[r] && isUrlNotExpired(autoLangStreams[r])) {
                    autoObjList.push({ res: r, url: cleanStreamUrl(autoLangStreams[r]), isHd: parseInt(r) >= 720, targetRes: r });
                }
            });

            const useHexPrimary = hexQualities.length > 0 && isUrlNotExpired(hexQualities[0].url);
            const primaryList = useHexPrimary ? hexQualities : (m3uQualities.length > 0 ? m3uQualities : (autoObjList.length > 0 ? autoObjList : hexQualities));
            const secondaryList = useHexPrimary ? (m3uQualities.length > 0 ? m3uQualities : autoObjList) : (autoObjList.length > 0 ? autoObjList : hexQualities);

            if (primaryList.length > 0) {
                primaryList.forEach(q => {
                    const alt = secondaryList.find(s => s.res === q.res);
                    if (alt && alt.url !== q.url) q.fallbackUrl = alt.url;
                });
                return primaryList;
            }

            // 3. Fallback to baseStream (dai_url / adfree_url) with standard resolutions
            if (baseStream && baseStream.startsWith("http")) {
                const qualities = [];
                standardRes.forEach(r => {
                    let qUrl = baseStream;
                    if (/(\d+p\d*|\d+)\.m3u8/i.test(qUrl)) {
                        qUrl = qUrl.replace(/(index__|\/)(\d+p\d*|\d+)\.m3u8/i, "$1" + r + ".m3u8");
                    }
                    qualities.push({ res: r, url: qUrl, isHd: parseInt(r) >= 720, targetRes: r });
                });
                return qualities;
            }

            // 4. Check auto_streams
            const autoStreams = m.auto_streams;
            if (autoStreams && autoStreams.length > 0 && autoStreams[0].auto) {
                const qualities = extractM3u8Qualities(autoStreams[0].auto, baseStream);
                if (qualities.length > 0) return qualities;
            }

            const fallbackUrl = cleanStreamUrl(cdn.Primary_Playback_URL || m.stream_url);
            if (fallbackUrl && fallbackUrl.startsWith("http")) {
                return [{ res: "Auto", url: fallbackUrl, isHd: false, targetRes: "Auto" }];
            }
            return [];
        }

        window.openQuality = function(matchId) {
            const m = findMatchById(matchId);
            if (!m) {
                alert("Match details not found.");
                return;
            }
            currentMatch = m;

            // Render sleek segmented Audio Language Selector
            const qLangWrap = document.getElementById("quality-lang-wrapper");
            const qLangList = document.getElementById("quality-lang-list");
            if (qLangWrap && qLangList) {
                const baseId = String(m.match_id || "").split("_")[0].toLowerCase();
                const siblings = allMatches.filter(x => {
                    const xBase = String(x.match_id || "").split("_")[0].toLowerCase();
                    return xBase === baseId && hasStream(x);
                });
                if (siblings.length > 1) {
                    qLangWrap.classList.remove("hidden");
                    qLangList.innerHTML = "";
                    siblings.forEach(sib => {
                        const sLang = sib.language || (String(sib.match_id).includes("_tam") ? "Tamil" : (String(sib.match_id).includes("_hin") ? "Hindi" : "English"));
                        const isCur = String(sib.match_id).toLowerCase() === String(m.match_id).toLowerCase();
                        const sBtn = document.createElement("button");
                        sBtn.type = "button";
                        sBtn.className = isCur
                            ? "py-1.5 px-3 rounded-lg text-xs font-black bg-red-600 text-white shadow-md transition flex items-center justify-center gap-1"
                            : "py-1.5 px-3 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition flex items-center justify-center gap-1";
                        sBtn.innerHTML = (isCur ? '<span>🎙️</span> ' : '') + esc(sLang);
                        sBtn.onclick = (e) => {
                            e.stopPropagation();
                            if (!isCur) window.openQuality(sib.match_id);
                        };
                        qLangList.appendChild(sBtn);
                    });
                } else {
                    qLangWrap.classList.add("hidden");
                }
            }

            // Smart auto-discovery: If selected match has no stream, find live stream with matching session/title keywords
            let streamObj = m;
            let qualities = parseQualities(streamObj);
            if (qualities.length === 0) {
                const cleanT = (s) => String(s || "").toLowerCase().replace(/\[[^\]]*\]/g, "").replace(/\([^\)]*\)/g, "").replace(/[^a-z0-9]/g, " ").replace(/\s+/g, " ").trim();
                const targetTitle = cleanT(m.match_name || m.title || "");
                if (targetTitle) {
                    const altLive = allMatches.find(x => {
                        if (!hasStream(x)) return false;
                        const xTitle = cleanT(x.match_name || x.title || "");
                        if (!xTitle) return false;
                        if (xTitle === targetTitle || targetTitle.includes(xTitle) || xTitle.includes(targetTitle)) return true;
                        const wA = targetTitle.split(" ").filter(w => w.length > 3);
                        const wB = xTitle.split(" ").filter(w => w.length > 3);
                        const common = wA.filter(w => wB.includes(w));
                        return common.length >= 2 || (common.length === 1 && (wA.length === 1 || wB.length === 1));
                    });
                    if (altLive) {
                        streamObj = Object.assign({}, m, {
                            stream_url: altLive.stream_url,
                            dai_url: altLive.dai_url,
                            adfree_url: altLive.adfree_url,
                            master_m3u8: altLive.master_m3u8,
                            google_m3u8_hex: altLive.google_m3u8_hex,
                            STREAMING_CDN: altLive.STREAMING_CDN
                        });
                        qualities = parseQualities(streamObj);
                    }
                }
            }

            const list = document.getElementById("quality-list");
            list.innerHTML = "";

            if (qualities.length === 0) { 
                alert("This match is not broadcasting live yet. Please check back at the scheduled start time."); 
                return; 
            }

            let rawTitle = m.title || m.match_name || "Live Match";
            if (m.team_1 && m.team_2) {
                rawTitle = `${m.team_1} vs ${m.team_2}`;
            }
            const cleanTitle = rawTitle.replace(/\s*\[(English|Hindi|Tamil|Kannada|Telugu|Bengali|ENG|HIN|TAM)\]/gi, '').trim();

            document.getElementById("player-title").textContent = cleanTitle;
            document.getElementById("player-event").textContent = m.event_name || m.tournament || m.event_category || m.title || "";

            const btnFull = document.getElementById("btn-full-player");
            if (btnFull) btnFull.href = "player.html?id=" + encodeURIComponent(m.match_id);

            

            const resOrder = { "Auto": 7, "1080p": 6, "720p": 5, "540p": 4, "480p": 3, "360p": 2, "240p": 1 };
            if (!qualities.some(q => q.res === "Auto") && qualities.length > 1) {
                qualities.unshift({ res: "Auto", url: qualities[0].url, isHd: true, targetRes: "Auto" });
            }
            qualities.sort((a, b) => (resOrder[b.res] || parseInt(b.res) || 0) - (resOrder[a.res] || parseInt(a.res) || 0));

            qualities.forEach(q => {
                const btn = document.createElement("button");
                btn.className = "w-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 hover:border-red-500 text-white py-2.5 rounded-xl text-xs sm:text-sm font-bold flex justify-between items-center px-4 transition duration-200 shadow-sm";
                const isHd = q.isHd || parseInt(q.res) >= 720;
                const isRecommended = (q.res === "Auto");
                
                let badgeText = '';
                if (isRecommended) {
                    badgeText = '<span class="bg-emerald-600 px-2 py-0.5 rounded text-[10px] font-black text-white">Recommended • Zero Lag</span>';
                } else if (q.res === "720p") {
                    badgeText = '<span class="bg-indigo-600 px-2 py-0.5 rounded text-[10px] font-black text-white">HD Smooth</span>';
                } else if (isHd) {
                    badgeText = '<span class="bg-red-600 px-2 py-0.5 rounded text-[10px] font-black text-white">Full HD</span>';
                }

                btn.innerHTML = '<span class="flex items-center gap-1.5">📺 ' + esc(q.res) + '</span>' + badgeText;
                btn.onclick = () => handleQualitySelect(q);
                list.appendChild(btn);
            });

            document.getElementById("quality-modal").classList.remove("hidden");
            document.getElementById("quality-modal").classList.add("flex");
        };

        window.closeModal = function() {
            document.getElementById("quality-modal").classList.add("hidden");
            document.getElementById("quality-modal").classList.remove("flex");
        };

        function handleQualitySelect(q) {
            closeModal();
            

            currentQuality = q;
            selectedStreamUrl = q.url;
            selectedRawUrl = q.url;

            // Direct route to player.html for best native fullscreen experience
            const targetParam = q.targetRes ? "&r=" + encodeURIComponent(q.targetRes) : "";
            location.href = "player.html?id=" + encodeURIComponent(currentMatch.match_id) + targetParam;
        }

        function renderCard(m) {
            const hasStreamUrl = hasStream(m);
            const isLive = (m.status||"").toUpperCase() === "LIVE" && hasStreamUrl;
            const isEnded = (m.status||"").toUpperCase() === "LIVE" && !hasStreamUrl;
            const img = m.src || m.image || (m.image_cdn && m.image_cdn.APP) || FALLBACK_IMG;
            
            let rawTitle = m.title || m.match_name || "Live Match";
            if (m.team_1 && m.team_2) {
                rawTitle = `${m.team_1} vs ${m.team_2}`;
            }
            const displayTitle = rawTitle.replace(/\s*\[(English|Hindi|Tamil|Kannada|Telugu|Bengali|ENG|HIN|TAM)\]/gi, '').trim();

            const baseId = String(m.match_id || "").split('_')[0].toLowerCase();
            const siblings = allMatches.filter(x => {
                const xBase = String(x.match_id || "").split('_')[0].toLowerCase();
                return xBase === baseId && hasStream(x);
            });

            const liveBadge = isLive 
                ? '<span class="inline-flex items-center gap-1.5 text-[10px] font-black text-white bg-red-600 px-2 py-0.5 rounded-full shadow-sm"><span class="w-1.5 h-1.5 bg-white rounded-full animate-ping"></span>LIVE NOW</span>' 
                : '<span class="inline-flex items-center text-[10px] font-bold text-slate-400 bg-slate-800/90 px-2 py-0.5 rounded-full border border-slate-700/60">UPCOMING</span>';

            let audioBadge = '';
            if (siblings.length > 1) {
                const langs = siblings.map(s => {
                    const l = s.language || (String(s.match_id).includes('_tam') ? 'TAM' : (String(s.match_id).includes('_hin') ? 'HIN' : 'ENG'));
                    return l.substring(0, 3).toUpperCase();
                });
                audioBadge = `<span class="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-300 bg-amber-500/20 border border-amber-500/30 px-2 py-0.5 rounded shadow-sm">🎙️ ${langs.join(' • ')}</span>`;
            } else {
                const lang = m.language || (String(m.match_id).includes('_tam') ? 'Tamil' : (String(m.match_id).includes('_hin') ? 'Hindi' : 'English'));
                audioBadge = `<span class="inline-flex items-center text-[10px] font-bold text-indigo-300 bg-indigo-500/20 border border-indigo-500/30 px-2 py-0.5 rounded shadow-sm uppercase">${esc(lang)}</span>`;
            }

            const formattedTime = formatMatchTime(m.startTime, isLive);

            const btn = isLive
                ? `<button class="w-full bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white py-2.5 rounded-xl text-xs font-black transition transform active:scale-95 shadow-lg shadow-red-900/40 flex items-center justify-center gap-1.5" onclick="openQuality('${esc(m.match_id)}')"><span>▶</span> WATCH LIVE</button>`
                : `<button class="w-full bg-slate-800/50 hover:bg-slate-800 text-slate-400 hover:text-slate-200 py-2.5 rounded-xl text-xs font-bold border border-slate-700/50 transition flex items-center justify-center gap-1.5" onclick="openQuality('${esc(m.match_id)}')"><span>⏳</span> ${esc(formattedTime)}</button>`;

            return `
                <div class="match-card ${isLive ? 'is-live' : ''} rounded-2xl overflow-hidden shadow-lg flex flex-col cursor-pointer" onclick="if(!event.target.closest('button')) openQuality('${esc(m.match_id)}');">
                    <div class="relative w-full aspect-[16/9] bg-slate-950 overflow-hidden">
                        <img class="w-full h-full object-cover transition duration-300 hover:scale-105" src="${esc(img)}" loading="lazy" onerror="this.src='${FALLBACK_IMG}'" alt="">
                        <div class="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent opacity-80"></div>
                        <div class="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                            ${liveBadge}
                        </div>
                        <div class="absolute top-2.5 right-2.5">
                            <span class="text-[9px] font-black text-indigo-300 bg-indigo-950/80 border border-indigo-500/30 px-2 py-0.5 rounded-full uppercase tracking-wider backdrop-blur-md">${esc(cleanCategory(m.event_category || m.category || 'Sports'))}</span>
                        </div>
                    </div>
                    <div class="p-4 flex-grow flex flex-col justify-between gap-3">
                        <div>
                            <div class="flex items-center gap-1.5 mb-1.5">
                                ${audioBadge}
                            </div>
                            <h3 class="text-sm font-extrabold text-white line-clamp-2 mb-1 leading-snug tracking-tight">${esc(displayTitle)}</h3>
                            <p class="text-[11px] text-slate-400 truncate">${esc(m.event_name || m.tournament || m.event_category || 'AryanStreams Hub')}</p>
                        </div>
                        <div>
                            <div class="text-[11px] text-slate-400 mb-2.5 flex items-center gap-1.5">
                                <svg class="h-3.5 w-3.5 text-slate-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                <span class="truncate font-medium">${esc(formattedTime)}</span>
                            </div>
                            ${btn}
                        </div>
                    </div>
                </div>
            `;
        }

        function render(filter) {
            currentFilter = filter;
            var q = (searchQuery || "").trim().toLowerCase();

            var filtered = allMatches.filter(m => {
                // Category match
                var cat = cleanCategory(m.event_category || m.category || "Sports");
                if (filter !== "ALL" && cat.toUpperCase() !== filter.toUpperCase()) {
                    return false;
                }
                // Search query match
                if (q) {
                    var title = (m.title || m.match_name || "").toLowerCase();
                    var ev = (m.event_name || m.tournament || "").toLowerCase();
                    var teams = `${m.team_1 || ''} ${m.team_2 || ''}`.toLowerCase();
                    if (!title.includes(q) && !ev.includes(q) && !teams.includes(q) && !cat.toLowerCase().includes(q)) {
                        return false;
                    }
                }
                return true;
            });
            
            // Group multi-language siblings into a single representative card
            function groupMatches(list) {
                const map = new Map();
                list.forEach(item => {
                    const baseId = String(item.match_id || "").split('_')[0].toLowerCase();
                    if (!map.has(baseId)) {
                        map.set(baseId, item);
                    } else {
                        const isEng = !String(item.match_id).includes('_') || (item.language && item.language.toLowerCase() === 'english');
                        if (isEng) map.set(baseId, item);
                    }
                });
                return Array.from(map.values());
            }

            const live = groupMatches(filtered.filter(m => (m.status||"").toUpperCase() === "LIVE" && hasStream(m)));
            const upcoming = groupMatches(filtered.filter(m => (m.status||"").toUpperCase() !== "LIVE" || !hasStream(m)));
            upcoming.sort((a, b) => {
                const da = parseFanCodeDate(a.startTime);
                const db = parseFanCodeDate(b.startTime);
                const ta = (da && da !== 'LIVE') ? da.getTime() : Number.MAX_SAFE_INTEGER;
                const tb = (db && db !== 'LIVE') ? db.getTime() : Number.MAX_SAFE_INTEGER;
                return ta - tb;
            });

            const ls = document.getElementById("live-section"), us = document.getElementById("upcoming-section");
            const es = document.getElementById("empty-state");
            
            if (live.length > 0) {
                ls.classList.remove("hidden");
                document.getElementById("live-grid").innerHTML = live.map(m => renderCard(m)).join("");
            } else {
                ls.classList.add("hidden");
            }

            if (upcoming.length > 0) {
                us.classList.remove("hidden");
                document.getElementById("upcoming-grid").innerHTML = upcoming.map(m => renderCard(m)).join("");
            } else {
                us.classList.add("hidden");
            }

            if (live.length === 0 && upcoming.length === 0) {
                es.classList.remove("hidden");
            } else {
                es.classList.add("hidden");
            }

            document.querySelectorAll(".filter-btn").forEach(b => {
                const isSelected = b.dataset.filter === filter;
                b.className = isSelected 
                    ? "filter-btn bg-red-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold shadow-lg shadow-red-950/30"
                    : "filter-btn bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition";
            });
        }

        function buildFilters(matches) {
            const rawCats = matches.map(m => cleanCategory(m.event_category || m.category || "Sports"));
            const cats = [...new Set(rawCats)].filter(Boolean);
            const c = document.getElementById("filters");
            c.innerHTML = '<button class="filter-btn bg-red-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold" data-filter="ALL">🔥 All</button>' + 
                cats.map(cat => '<button class="filter-btn bg-slate-900/80 text-slate-300 px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold" data-filter="'+esc(cat)+'">'+esc(cat)+'</button>').join("");
            
            c.addEventListener("click", e => { 
                var btn = e.target.closest(".filter-btn");
                if (btn && btn.dataset.filter) render(btn.dataset.filter); 
            });
        }

        // Search Input Handlers
        const sInput = document.getElementById("match-search");
        const clearBtn = document.getElementById("clear-search");
        if (sInput) {
            sInput.addEventListener("input", function() {
                searchQuery = this.value;
                if (clearBtn) clearBtn.classList.toggle("hidden", !searchQuery);
                render(currentFilter);
            });
        }
        if (clearBtn) {
            clearBtn.addEventListener("click", function() {
                if (sInput) {
                    sInput.value = "";
                    searchQuery = "";
                    this.classList.add("hidden");
                    render(currentFilter);
                }
            });
        }

        function parseM3uText(text) {
            if (!text) return [];
            const lines = text.split("\n");
            const list = [];
            let cur = null;
            for (let rawLine of lines) {
                const line = rawLine.trim();
                if (line.startsWith("#EXTINF:")) {
                    cur = {};
                    const idMatch = line.match(/tvg-id="([^"]+)"/i);
                    cur.match_id = idMatch ? idMatch[1] : "";
                    const nameMatch = line.match(/tvg-name="([^"]+)"/i);
                    cur.match_name = nameMatch ? nameMatch[1] : "";
                    cur.title = cur.match_name;
                    const logoMatch = line.match(/tvg-logo="([^"]+)"/i);
                    cur.src = logoMatch ? logoMatch[1] : "";
                    const langMatch = line.match(/tvg-language="([^"]+)"/i);
                    cur.language = langMatch ? langMatch[1] : "English";
                    const groupMatch = line.match(/group-title="([^"]+)"/i);
                    cur.event_category = cleanCategory(groupMatch ? groupMatch[1] : "Sports");
                    cur.event_name = cur.event_category;
                    const commaSplit = line.split(",");
                    if (commaSplit.length > 1 && !cur.title) {
                        cur.title = commaSplit[commaSplit.length - 1].trim();
                        cur.match_name = cur.title;
                    }
                } else if (line.startsWith("http") && cur) {
                    const streamUrl = cleanStreamUrl(line);
                    if (!isValidStreamUrl(streamUrl)) {
                        cur = null;
                        continue;
                    }
                    cur.stream_url = streamUrl;
                    cur.dai_url = streamUrl;
                    cur.adfree_url = streamUrl;
                    cur.status = "LIVE";
                    cur.startTime = "Live Now";
                    if (cur.match_id) {
                        const baseId = String(cur.match_id).split("_")[0].toLowerCase();
                        const lang = (cur.language || "English").trim();
                        const langLower = lang.toLowerCase();
                        const langCode = langLower.substring(0, 3);
                        if (langLower !== "english" && !String(cur.match_id).toLowerCase().includes("_")) {
                            cur.match_id = `${baseId}_${langCode}`;
                        }
                        if (!cur.title.toLowerCase().includes(langLower) && !cur.title.toLowerCase().includes(`[${langCode}]`)) {
                            cur.title = `${cur.title} [${lang}]`;
                            cur.match_name = cur.title;
                        }
                        list.push(cur);
                    }
                    cur = null;
                }
            }
            return list;
        }

        async function fetchM3uMatches() {
            const m3uMap = new Map();
            const urls = [
                BACKUP_M3U_API + "?t=" + Date.now(),
                "https://raw.githubusercontent.com/sportlive18/Fancode-New-Auto-Update/main/fancode2.m3u?t=" + Date.now(),
                M3U_API + "?t=" + Date.now(),
                "./data/fancode.m3u?t=" + Date.now(),
                "https://raw.githubusercontent.com/sportlive18/Fancode-New-Auto-Update/main/fancode.m3u?t=" + Date.now(),
                "https://raw.githubusercontent.com/sportlive18/Fancode-New-Auto-Update/main/fancode3.m3u?t=" + Date.now()
            ];

            await Promise.allSettled(urls.map(async (u) => {
                try {
                    const r = await fetch(u, { cache: "no-store" });
                    if (!r.ok) return;
                    const text = await r.text();
                    const parsed = parseM3uText(text);
                    parsed.forEach(m => {
                        const uniqueId = String(m.match_id || "").toLowerCase();
                        if (!m3uMap.has(uniqueId)) {
                            m3uMap.set(uniqueId, m);
                        } else {
                            const ex = m3uMap.get(uniqueId);
                            if (!ex.stream_url && m.stream_url) {
                                m3uMap.set(uniqueId, m);
                            }
                        }
                    });
                } catch (_) {}
            }));

            const list = Array.from(m3uMap.values());
            await Promise.allSettled(list.map(async (item) => {
                if (item.stream_url && item.stream_url.includes(".m3u8")) {
                    try {
                        const fetchUrl = isDirectCorsHost(item.stream_url) ? item.stream_url : toProxiedUrl(item.stream_url);
                        const r = await fetch(fetchUrl, { cache: "no-store" });
                        if (r.ok) {
                            const mText = await r.text();
                            if (mText && mText.includes("#EXT-X-STREAM-INF")) {
                                item.master_m3u8 = mText;
                            }
                        }
                    } catch (_) {}
                }
            }));
            return list;
        }

        async function fetchJsonMatches() {
            const jsonMap = new Map();
            const urls = [
                "https://sportlink-fancode10.pages.dev/fan.json?t=" + Date.now(),
                BACKUP_JSON_API + "?t=" + Date.now(),
                "https://raw.githubusercontent.com/kajju027/Fancode-Events-Json/refs/heads/main/fancode.json?t=" + Date.now(),
                JSON_API + "?t=" + Date.now(),
                "./data/fancode.json?t=" + Date.now()
            ];

            await Promise.allSettled(urls.map(async (u) => {
                try {
                    const r = await fetch(u, { cache: "no-store" });
                    if (!r.ok) return;
                    const data = await r.json();
                    const matches = data.matches || (Array.isArray(data) ? data : []);
                    matches.forEach(jm => {
                        const uniqueId = String(jm.match_id || "").toLowerCase();
                        if (!jsonMap.has(uniqueId)) {
                            jsonMap.set(uniqueId, jm);
                        } else {
                            const ex = jsonMap.get(uniqueId);
                            if ((!ex.dai_url && !ex.stream_url) && (jm.dai_url || jm.stream_url || jm.adfree_url || (jm.streams && jm.streams.primary))) {
                                jsonMap.set(uniqueId, Object.assign({}, ex, jm));
                            } else {
                                if (jm.streams && !ex.streams) ex.streams = jm.streams;
                                if (jm.auto_streams && !ex.auto_streams) ex.auto_streams = jm.auto_streams;
                                if (jm.google_m3u8_hex && !ex.google_m3u8_hex) ex.google_m3u8_hex = jm.google_m3u8_hex;
                                if (jm.STREAMING_CDN && !ex.STREAMING_CDN) ex.STREAMING_CDN = jm.STREAMING_CDN;
                            }
                        }
                    });
                } catch (_) {}
            }));

            return Array.from(jsonMap.values());
        }

        async function fetchAllMatches() {
            const [m3uResult, jsonResult] = await Promise.allSettled([
                fetchM3uMatches(),
                fetchJsonMatches()
            ]);
            const m3uMatches = m3uResult.status === "fulfilled" ? m3uResult.value : [];
            const jsonMatches = jsonResult.status === "fulfilled" ? jsonResult.value : [];

            const combinedMap = new Map();

            m3uMatches.forEach(m => {
                const uniqueId = String(m.match_id).toLowerCase();
                combinedMap.set(uniqueId, m);
            });

            for (const jm of jsonMatches) {
                const rawId = String(jm.match_id || "").toLowerCase();
                const baseId = rawId.split("_")[0];
                const targetKey = combinedMap.has(rawId) ? rawId : (combinedMap.has(baseId) ? baseId : rawId);

                if (combinedMap.has(targetKey)) {
                    const existing = combinedMap.get(targetKey);
                    if (jm.startTime && (!existing.startTime || existing.startTime === "Live Now")) existing.startTime = jm.startTime;
                    if (!existing.team_1 && jm.team_1) existing.team_1 = jm.team_1;
                    if (!existing.team_2 && jm.team_2) existing.team_2 = jm.team_2;
                    if (!existing.event_name && (jm.event_name || jm.tournament)) existing.event_name = jm.event_name || jm.tournament;
                    if (jm.STREAMING_CDN && !existing.STREAMING_CDN) existing.STREAMING_CDN = jm.STREAMING_CDN;
                    if (jm.google_m3u8_hex && !existing.google_m3u8_hex) existing.google_m3u8_hex = jm.google_m3u8_hex;
                    if (jm.streams && !existing.streams) existing.streams = jm.streams;
                    if (jm.auto_streams && !existing.auto_streams) existing.auto_streams = jm.auto_streams;
                    if ((jm.dai_url || jm.adfree_url) && !existing.json_dai_url) existing.json_dai_url = jm.dai_url || jm.adfree_url;
                    if (!existing.src && jm.src) existing.src = jm.src;
                    if (hasStream(existing)) existing.status = "LIVE";
                } else {
                    combinedMap.set(targetKey, jm);
                }
            }

            combinedMap.forEach((m, key) => {
                const baseId = String(m.match_id).split("_")[0].toLowerCase();
                if (key !== baseId && combinedMap.has(baseId)) {
                    const parent = combinedMap.get(baseId);
                    if (!m.src && parent.src) m.src = parent.src;
                    if (!parent.src && m.src) parent.src = m.src;
                    if (!m.startTime && parent.startTime) m.startTime = parent.startTime;
                    if (!parent.startTime && m.startTime) parent.startTime = m.startTime;
                    if (!m.team_1 && parent.team_1) m.team_1 = parent.team_1;
                    if (!parent.team_1 && m.team_1) parent.team_1 = parent.team_1;
                    if (!m.team_2 && parent.team_2) m.team_2 = parent.team_2;
                    if (!parent.team_2 && m.team_2) parent.team_2 = parent.team_2;
                    if (!m.event_name && parent.event_name) m.event_name = parent.event_name;
                    if (!parent.event_name && m.event_name) parent.event_name = m.event_name;
                    if (parent.event_category) m.event_category = cleanCategory(parent.event_category);
                }
            });

            // Client-side purge of old ended matches
            var now = Date.now();
            var valid = [];
            combinedMap.forEach(m => {
                if (hasStream(m)) {
                    valid.push(m);
                    return;
                }
                if (m.startTime) {
                    var d = parseFanCodeDate(m.startTime);
                    if (d && d !== 'LIVE') {
                        var diffHours = (now - d.getTime()) / (1000 * 3600);
                        if (diffHours > 3.5) return; // Skip old ended matches
                    }
                }
                valid.push(m);
            });

            return valid;
        }

        async function loadData() {
            try {
                const matches = await fetchAllMatches();
                document.getElementById("loader").style.display = "none";
                allMatches = dedup(matches);
                const lc = allMatches.filter(m => (m.status||"").toUpperCase() === "LIVE" && hasStream(m)).length;
                document.getElementById("live-count").textContent = lc;
                buildFilters(allMatches);
                render("ALL");
            } catch (err) {
                document.getElementById("loader").innerHTML = '<p class="text-red-500 font-semibold">Failed to load matches. Please refresh to retry.</p>';
            }
        }

        loadData();

        const btnShare = document.getElementById("btn-share-match");
        if (btnShare) {
            btnShare.addEventListener("click", function() {
                if (!currentMatch) return;
                const shareUrl = window.location.origin + "/player.html?id=" + encodeURIComponent(currentMatch.match_id) + (currentQuality && currentQuality.targetRes ? "&r=" + encodeURIComponent(currentQuality.targetRes) : "");
                const shareTitle = currentMatch.title || currentMatch.match_name || "AryanStreams Live Sports";
                if (navigator.share) {
                    navigator.share({ title: shareTitle, url: shareUrl }).catch(function(){});
                } else if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(shareUrl).then(function() {
                        alert("Match link copied to clipboard:\n" + shareUrl);
                    }).catch(function() {
                        prompt("Copy match link:", shareUrl);
                    });
                } else {
                    prompt("Copy match link:", shareUrl);
                }
            });
        }


        // Auto-refresh matches every 60s
        setInterval(async () => {
            try {
                const matches = await fetchAllMatches();
                allMatches = dedup(matches);
                const lc = allMatches.filter(m => (m.status||"").toUpperCase() === "LIVE" && hasStream(m)).length;
                document.getElementById("live-count").textContent = lc;
                render(currentFilter);
            } catch (e) {}
        }, 60 * 1000);
    })();
