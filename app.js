// Cek Akun Bodong — frontend. No API key here, ever: calls /api/check.
(function () {
  var form = document.getElementById('form');
  var input = document.getElementById('username');
  var btn = document.getElementById('btn');
  var status = document.getElementById('status');
  var result = document.getElementById('result');

  // Anonymous ID so unique users can be counted (no personal data).
  var anonId = null;
  try {
    anonId = localStorage.getItem('cab_anon_id');
    if (!anonId) {
      anonId = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : 'anon-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('cab_anon_id', anonId);
    }
  } catch (e) { anonId = 'anon-no-storage'; }

  function fmt(n) { return Number(n || 0).toLocaleString('id-ID'); }

  function showStatus(text, isError) {
    status.hidden = false;
    status.textContent = text;
    status.className = 'status' + (isError ? ' error' : '');
  }

  function labelClass(label) {
    if (label === 'Aman') return 'aman';
    if (label === 'Risiko Tinggi') return 'risiko';
    return 'hati';
  }

  function render(data) {
    var p = data.profile;
    var cls = labelClass(data.label);

    var pic = document.getElementById('pic');
    if (p.profilePicture) { pic.src = p.profilePicture; pic.hidden = false; }
    else { pic.hidden = true; pic.removeAttribute('src'); }

    document.getElementById('pname').textContent =
      (p.fullName || p.username) + (p.verified ? ' ✔' : '');
    document.getElementById('puser').textContent = '@' + p.username + (p.private ? ' · akun dikunci' : '');
    document.getElementById('pstats').textContent =
      fmt(p.followers) + ' followers · ' + fmt(p.following) + ' following · ' + fmt(p.posts) + ' postingan';

    var scoreEl = document.getElementById('score');
    scoreEl.textContent = data.score;
    scoreEl.className = 'score ' + cls;
    var labelEl = document.getElementById('label');
    labelEl.textContent = data.label;
    labelEl.className = 'label ' + cls;
    var fill = document.getElementById('barfill');
    fill.className = 'bg-' + cls;
    fill.style.width = data.score + '%';

    var ul = document.getElementById('reasons');
    ul.innerHTML = '';
    data.reasons.forEach(function (r) {
      var li = document.createElement('li');
      li.className = r.type === 'good' ? 'good' : 'bad';
      li.textContent = r.text;
      ul.appendChild(li);
    });

    // Shareable link + prefilled share text.
    var url = location.origin + location.pathname + '?u=' + encodeURIComponent(p.username);
    var text = 'Akun IG @' + p.username + ' skor risikonya ' + data.score + '/100 (' + data.label +
      ') menurut Cek Akun Bodong. Cek penjual sebelum transfer:';
    document.getElementById('share-x').href =
      'https://twitter.com/intent/tweet?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url);
    document.getElementById('share-wa').href =
      'https://wa.me/?text=' + encodeURIComponent(text + ' ' + url);
    document.getElementById('share-tg').href =
      'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text);
    document.getElementById('copy').onclick = function () {
      var done = function () { document.getElementById('copy').textContent = 'Link tersalin ✓'; };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { prompt('Salin link ini:', url); });
      } else { prompt('Salin link ini:', url); }
    };

    status.hidden = true;
    result.hidden = false;
    window.mindcase?.finish();
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function check(username) {
    window.mindcase?.start();
    btn.disabled = true;
    btn.textContent = 'Mengecek…';
    result.hidden = true;
    showStatus('Lagi cek akun @' + username.replace(/^@/, '') + ' … tunggu sebentar ya.', false);

    fetch('/api/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username, anonId: anonId }),
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.error || 'Ada masalah. Coba lagi ya.');
          return data;
        });
      })
      .then(render)
      .catch(function (err) { showStatus(err.message || 'Ada masalah. Coba lagi ya.', true); })
      .finally(function () { btn.disabled = false; btn.textContent = 'Cek'; });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var u = input.value.trim();
    if (u) check(u);
  });

  document.querySelectorAll('.chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      input.value = chip.getAttribute('data-user');
      check(input.value);
    });
  });

  // Deep link: ?u=username auto-checks (shared results).
  var params = new URLSearchParams(location.search);
  var shared = params.get('u');
  if (shared) { input.value = shared; check(shared); }
})();
