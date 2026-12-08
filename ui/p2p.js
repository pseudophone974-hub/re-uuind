// Transfert direct d'appareil à appareil (WebRTC) : gratuit, sans limite de taille, et par le Wi-Fi local quand les deux sont sur le même réseau.
// La signalisation (échange de l'« adresse » de chaque appareil) passe par le Worker Cloudflare ; les données, jamais.
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] };
const CH = 32768;
export function makeP2P(sendSignal) {
  const offers = new Map(), sessions = new Map();
  const rnd = () => Math.random().toString(36).slice(2, 10);
  async function flush(s) { for (const c of s.pending.splice(0)) { try { await s.pc.addIceCandidate(c); } catch { /* ignoré */ } } }
  const api = {
    offers,
    offer(fid, file) { offers.set(fid, file); },
    // Côté récepteur : demande le fichier `fid` à `from`
    request(from, fid, onProgress, timeoutMs = 25000) {
      return new Promise((resolve, reject) => {
        const sid = rnd(), pc = new RTCPeerConnection(ICE), dc = pc.createDataChannel('f'); dc.binaryType = 'arraybuffer';
        const s = { pc, pending: [], remote: false, from }; sessions.set(sid, s);
        let head = null, got = 0, parts = [], timer = setTimeout(() => fail(new Error("Connexion impossible : l'autre personne doit avoir l'app ouverte")), timeoutMs);
        const fail = e => { clearTimeout(timer); sessions.delete(sid); try { pc.close(); } catch { /* */ } reject(e); };
        pc.onicecandidate = e => e.candidate && sendSignal(from, { t: 'ice', sid, c: e.candidate });
        pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') fail(new Error('Connexion directe impossible')); };
        dc.onmessage = ev => {
          if (typeof ev.data === 'string') { const m = JSON.parse(ev.data); if (m.head) { head = m.head; clearTimeout(timer); timer = setTimeout(() => fail(new Error('Transfert interrompu')), 30000); } else if (m.done) { clearTimeout(timer); sessions.delete(sid); pc.close(); resolve({ blob: new Blob(parts, { type: head?.mime || '' }), meta: head }); } else if (m.err) fail(new Error(m.err)); return; }
          parts.push(ev.data); got += ev.data.byteLength; clearTimeout(timer); timer = setTimeout(() => fail(new Error('Transfert interrompu')), 30000); onProgress && onProgress(head ? got / head.size : 0, got);
        };
        dc.onopen = () => dc.send(JSON.stringify({ go: fid }));
        pc.createOffer().then(o => pc.setLocalDescription(o)).then(() => sendSignal(from, { t: 'offer', sid, fid, sdp: pc.localDescription })).catch(fail);
        s.fail = fail;
      });
    },
    // Reçoit un message de signalisation
    async signal(from, d) {
      if (d.t === 'offer') {
        const file = offers.get(d.fid); const pc = new RTCPeerConnection(ICE), s = { pc, pending: [], remote: false, from }; sessions.set(d.sid, s);
        pc.onicecandidate = e => e.candidate && sendSignal(from, { t: 'ice', sid: d.sid, c: e.candidate });
        pc.ondatachannel = ev => {
          const dc = ev.channel; dc.binaryType = 'arraybuffer';
          dc.onmessage = async m => {
            if (typeof m.data !== 'string' || !JSON.parse(m.data).go) return;
            if (!file) { dc.send(JSON.stringify({ err: 'Fichier plus disponible (l\'envoyeur a fermé l\'app)' })); return; }
            dc.send(JSON.stringify({ head: { name: file.name, size: file.size, mime: file.type } })); dc.bufferedAmountLowThreshold = 1 << 20;
            for (let off = 0; off < file.size; off += CH) {
              while (dc.bufferedAmount > 4 << 20) await new Promise(r => { dc.onbufferedamountlow = () => r(); });
              dc.send(await file.slice(off, off + CH).arrayBuffer());
            }
            dc.send(JSON.stringify({ done: 1 })); setTimeout(() => { try { pc.close(); } catch { /* */ } sessions.delete(d.sid); }, 4000);
          };
        };
        await pc.setRemoteDescription(d.sdp); s.remote = true; await flush(s);
        const ans = await pc.createAnswer(); await pc.setLocalDescription(ans); sendSignal(from, { t: 'answer', sid: d.sid, sdp: pc.localDescription });
      } else if (d.t === 'answer') {
        const s = sessions.get(d.sid); if (!s) return; await s.pc.setRemoteDescription(d.sdp); s.remote = true; await flush(s);
      } else if (d.t === 'ice') {
        const s = sessions.get(d.sid); if (!s) return; if (s.remote) { try { await s.pc.addIceCandidate(d.c); } catch { /* */ } } else s.pending.push(d.c);
      }
    },
  };
  return api;
}
