(() => {
  const $ = id => document.getElementById(id);
  const en = document.documentElement.lang === 'en';
  const t = (es, english) => en ? english : es;
  const number = n => n.toFixed(1).replace('.', en ? '.' : ',');
  function status(message) {
    if ($('feedback').textContent !== message) $('feedback').textContent = message;
  }
  const delay = $('delay');
  let audio, timer, started, baseline;
  const seconds = () => Number(delay.value);
  function tune(value) {
    delay.value = value;
    $('value').textContent = number(seconds()) + ' s';
    delay.setAttribute('aria-valuetext', number(seconds()) + t(' segundos', ' seconds'));
    if (audio) audio.nodes.forEach(node => { node.delayTime.value = seconds() / 2; });
  }
  if (delay) {
    delay.oninput = () => tune(seconds());
    document.querySelectorAll('[data-step]').forEach(b => {
      b.onclick = () => tune(seconds() + Number(b.dataset.step));
    });
    tune(seconds());
  }
  if ($('measure')) {
    const button = $('measure');
    const initial = button.textContent;
    function finish() {
      clearInterval(timer);
      started = undefined;
      delay.disabled = false;
      document.querySelectorAll('[data-step]').forEach(b => { b.disabled = false; });
      button.textContent = initial;
      $('cancel').hidden = true;
    }
    $('cancel').onclick = () => { finish(); $('elapsed').textContent = ''; };
    button.onclick = () => {
      if (started !== undefined) {
        const delta = (performance.now() - started) / 1000;
        finish();
        if (delta + baseline > Number(delay.max)) {
          $('elapsed').textContent = t('Supera los 180 s. Prueba otra señal.', 'Over 180 s. Try another stream.');
          return;
        }
        tune(baseline + delta);
        $('elapsed').textContent = t('Retardo ajustado a ', 'Delay set to ') + number(seconds()) + ' s';
        return;
      }
      delay.disabled = true;
      document.querySelectorAll('[data-step]').forEach(b => { b.disabled = true; });
      baseline = seconds();
      started = performance.now();
      button.textContent = t('Ya lo veo en la tele', 'I see it on TV');
      $('cancel').hidden = false;
      const tick = () => {
        const delta = (performance.now() - started) / 1000;
        if (delta + baseline > Number(delay.max)) {
          finish();
          $('elapsed').textContent = t('Límite de 180 s. Reduce el retardo y vuelve a medir.', '180 s limit. Reduce the delay and try again.');
        } else $('elapsed').textContent = '+ ' + number(delta) + ' s';
      };
      tick();
      timer = setInterval(tick, 100);
    };
    const play = $('play'), demo = $('demo'), url = $('stream');
    const playLabel = play.textContent, demoLabel = demo.textContent;
    const station = $('station');
    const streams = {};
    const custom = station.options[0];
    for (const name of Object.keys(streams)) station.add(new Option(name, name), custom);
    station.selectedIndex = 0;
    $('custom').hidden = true;
    station.onchange = () => {
      stop();
      $('custom').hidden = station.value !== 'custom';
    };
    function stop(message = '') {
      const session = audio;
      audio = null;
      if (session) {
        clearInterval(session.refresh);
        clearTimeout(session.timeout);
        if (session.media) {
          session.media.onerror = session.media.onended = null;
          session.media.pause();
          session.media.removeAttribute('src');
          session.media.load();
        }
        session.context.close().catch(() => {});
      }
      finish();
      $('elapsed').textContent = '';
      url.disabled = play.disabled = demo.disabled = false;
      play.textContent = playLabel;
      demo.textContent = demoLabel;
      status(message);
    }
    async function start(test) {
      if (audio) return stop();
      let src;
      if (!test) {
        try {
          src = new URL(station.value === 'custom' ? url.value.trim() : streams[station.value]);
          if (src.protocol !== 'https:' || src.username || src.password) throw new Error();
        } catch {
          url.focus();
          return status(t('Usa una dirección HTTPS de audio sin usuario ni contraseña.', 'Use an HTTPS audio URL without a username or password.'));
        }
      }
      const session = {};
      const fail = () => {
        if (audio !== session) return;
        if (!test && station.value !== 'custom') {
          stop(t('No se pudo escuchar esta emisora. Vuelve a intentarlo o elige otra.', 'This station is unavailable. Try again or choose another station.'));
          return;
        }
        stop(t('No se pudo reproducir. Comprueba el enlace directo, el formato y el permiso CORS de la emisora.', 'Playback failed. Check the direct link, format and the station’s CORS permissions.'));
      };
      try {
        const context = new AudioContext();
        session.context = context;
        audio = session;
        // Web Audio requires each node's maximum to be strictly below 180 s.
        const node = context.createDelay(90);
        const second = context.createDelay(90);
        session.nodes = [node, second];
        tune(seconds());
        node.connect(second);
        second.connect(context.destination);
        const ready = context.resume();
        play.disabled = test;
        demo.disabled = !test;
        url.disabled = true;
        (test ? demo : play).textContent = t('Detener', 'Stop');
        status(t('Conectando…', 'Connecting…'));
        session.timeout = setTimeout(fail, 30000);
        if (test) {
          // Generate a short, quiet cue every two seconds on the same delay line.
          const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
          const samples = buffer.getChannelData(0);
          for (let i = 0; i < 0.14 * context.sampleRate; i++) {
            const time = i / context.sampleRate;
            samples[i] = 0.12 * Math.sin(2 * Math.PI * 660 * time) * Math.sin(Math.PI * time / 0.14);
          }
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.loop = true;
          source.connect(node);
          source.start();
          await ready;
        } else {
          const media = session.media = new Audio();
          media.crossOrigin = 'anonymous';
          media.onerror = fail;
          media.onended = () => {
            if (audio === session) session.timeout = setTimeout(() => {
              if (audio === session) stop(t('Fin del audio.', 'Audio ended.'));
            }, seconds() * 1000);
          };
          context.createMediaElementSource(media).connect(node);
          media.src = src.href;
          await Promise.all([ready, media.play()]);
        }
        if (audio !== session) return;
        clearTimeout(session.timeout);
        const since = context.currentTime;
        function report() {
          const remaining = Math.ceil(seconds() - (context.currentTime - since));
          status(remaining > 0 ? t('Acumulando audio… ', 'Buffering audio… ') + remaining + ' s'
            : test ? t('Tono de prueba cada 2 s.', 'Test tone every 2 s.')
            : session.media.readyState < 2 ? t('Esperando señal…', 'Waiting for signal…') : t('Radio en reproducción.', 'Radio playing.'));
        }
        report();
        session.refresh = setInterval(report, 250);
      } catch {
        if (audio === session) fail();
        else if (!session.context) status(t('Este navegador no admite Web Audio.', 'Web Audio is unavailable in this browser.'));
      }
    }
    play.onclick = () => start(false);
    demo.onclick = () => start(true);
    window.addEventListener('pagehide', () => { stop(); url.value = ''; });
  }
  if ($('playlist')) {
    $('check').onclick = () => {
      const input = $('playlist').value.trim();
      if (!input) return status(t('Pega una lista para comprobarla.', 'Paste a playlist to check it.'));
      const lines = input.split(/\r?\n/).map(line => line.trim());
      if (lines.some(line => line.startsWith('#EXT-X-'))) {
        return status(t('Parece un manifiesto HLS de vídeo o audio. Usa una lista de canales.', 'This looks like an HLS media manifest. Use a channel list.'));
      }
      const errors = [];
      let pending = 0, valid = 0;
      if (!/^#EXTM3U(?:\s|$)/.test(lines[0])) errors.push(t('Falta #EXTM3U al inicio.', 'Missing #EXTM3U header.'));
      const missing = () => errors.push(t('Falta una URL tras la línea ', 'Missing URL after line ') + pending + '.');
      lines.forEach((line, i) => {
        if (!line) return;
        if (line.startsWith('#EXTINF:')) {
          if (pending) missing();
          pending = i + 1;
          if (!/,\s*\S/.test(line)) errors.push(t('Falta el nombre en la línea ', 'Missing name on line ') + pending + '.');
        } else if (!line.startsWith('#')) {
          if (!pending) errors.push(t('Falta #EXTINF antes de la línea ', 'Missing #EXTINF before line ') + (i + 1) + '.');
          try {
            const address = new URL(line);
            if (!['http:', 'https:'].includes(address.protocol) || !address.hostname) throw new Error();
            if (pending) valid++;
          } catch { errors.push(t('Revisa la URL HTTP(S) de la línea ', 'Check the HTTP(S) URL on line ') + (i + 1) + '.'); }
          pending = 0;
        }
      });
      if (pending) missing();
      if (!valid) errors.push(t('No se encontraron canales con URL HTTP(S).', 'No channels with HTTP(S) URLs found.'));
      status(t('Pares de canal y URL válidos', 'Valid channel and URL pairs') + ' · ' + valid + '. ' +
        (errors.length ? errors.slice(0, 4).join(' ') + (errors.length > 4 ? ' (+' + (errors.length - 4) + ')' : '') : t('Estructura básica correcta.', 'Basic structure looks good.')));
    };
    $('clear').onclick = () => { $('playlist').value = ''; status(''); };
    window.addEventListener('pagehide', $('clear').onclick);
  }
  if ($('score')) {
    const scores = [0, 0], pending = [];
    function render() {
      $('score').textContent = scores.join(' – ');
      $('undo').disabled = !pending.length;
      delay.disabled = pending.length > 0;
      status(pending.length ? t('Goles pendientes', 'Pending goals') + ' · ' + pending.length : '');
    }
    document.querySelectorAll('[data-team]').forEach(button => {
      button.onclick = () => {
        const team = Number(button.dataset.team);
        const event = {team};
        event.timer = setTimeout(() => {
          scores[team]++;
          pending.splice(pending.indexOf(event), 1);
          render();
        }, seconds() * 1000);
        pending.push(event);
        render();
      };
    });
    $('undo').onclick = () => { clearTimeout(pending.pop().timer); render(); };
    $('reset').onclick = () => {
      pending.splice(0).forEach(event => clearTimeout(event.timer));
      scores.fill(0);
      render();
    };
    render();
  }
})();
