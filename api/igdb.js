var cachedToken = null;
var tokenExpiresAt = 0;

function sendError(res, status, message) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({ error: message });
}

async function getAccessToken() {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) return cachedToken;

  var tokenUrl = new URL('https://id.twitch.tv/oauth2/token');
  tokenUrl.searchParams.set('client_id', process.env.IGDB_CLIENT_ID || '');
  tokenUrl.searchParams.set('client_secret', process.env.IGDB_CLIENT_SECRET || '');
  tokenUrl.searchParams.set('grant_type', 'client_credentials');

  var response = await fetch(tokenUrl, { method: 'POST' });
  if (!response.ok) throw new Error('IGDB authentication failed (' + response.status + ').');

  var data = await response.json();
  if (!data.access_token || !data.expires_in) {
    throw new Error('IGDB authentication returned an invalid token response.');
  }

  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + data.expires_in * 1000;
  return cachedToken;
}

function escapeSearch(query) {
  return query.replace(/[\r\n]/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function mapGame(game) {
  var devs = [];
  var pubs = [];
  var others = [];
  var seen = {};
  (game.involved_companies || []).forEach(function(ic) {
    var name = ic && ic.company && ic.company.name ? String(ic.company.name).trim() : '';
    var key = name.toLowerCase();
    if (!name || seen[key]) return;
    seen[key] = true;
    if (ic.developer) devs.push(name);
    else if (ic.publisher) pubs.push(name);
    else others.push(name);
  });
  var companies = devs.concat(pubs, others).slice(0, 4);
  return {
    igdbId: game.id,
    title: game.name,
    releaseYear: game.first_release_date
      ? String(new Date(game.first_release_date * 1000).getUTCFullYear())
      : '',
    poster: game.cover && game.cover.image_id
      ? 'https://images.igdb.com/igdb/image/upload/t_cover_big/' + game.cover.image_id + '.jpg'
      : null,
    genres: (game.genres || []).map(function(genre) { return genre.name; }).filter(Boolean),
    companies: companies,
    developer: devs[0] || companies[0] || null,
    collection: (game.collections && game.collections[0] && game.collections[0].name) || null,
    type: 'game'
  };
}

async function igdbPost(accessToken, path, body) {
  var response = await fetch('https://api.igdb.com/v4/' + path, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Client-ID': process.env.IGDB_CLIENT_ID,
      'Authorization': 'Bearer ' + accessToken,
      'Content-Type': 'text/plain'
    },
    body: body
  });
  if (!response.ok) throw new Error('IGDB ' + path + ' failed (' + response.status + ').');
  return response.json();
}

async function handleFranchise(res, accessToken, gameId) {
  var rows = await igdbPost(
    accessToken,
    'games',
    'fields name, collections.name, franchises.name; where id = ' + gameId + '; limit 1;'
  );
  var game = rows && rows[0];
  if (!game) return res.status(200).json(null);

  var col = game.collections && game.collections[0];
  var fran = game.franchises && game.franchises[0];
  var group = col || fran;
  if (!group || !group.id) return res.status(200).json(null);

  var field = col ? 'collections' : 'franchises';
  var baseQuery = 'fields name, first_release_date; where ' + field + ' = (' + group.id + ') & parent_game = null & version_parent = null';
  var list;
  try {
    list = await igdbPost(accessToken, 'games', baseQuery + ' & game_type = 0; sort first_release_date asc; limit 100;');
  } catch (e) {
    list = await igdbPost(accessToken, 'games', baseQuery + '; sort first_release_date asc; limit 100;');
  }
  if (!Array.isArray(list) || list.length === 0) {
    list = await igdbPost(accessToken, 'games', baseQuery + '; sort first_release_date asc; limit 100;');
  }
  var seen = {};
  var titles = (list || []).filter(function(g) {
    if (!g || !g.name) return false;
    var k = g.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  }).map(function(g) {
    return {
      id: g.id,
      name: g.name,
      year: g.first_release_date ? String(new Date(g.first_release_date * 1000).getUTCFullYear()) : ''
    };
  });
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800');
  return res.status(200).json({
    id: group.id,
    name: group.name || '',
    source: col ? 'collection' : 'franchise',
    total: titles.length,
    titles: titles
  });
}

module.exports = async function(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendError(res, 405, 'Method not allowed.');
  }

  if (!process.env.IGDB_CLIENT_ID || !process.env.IGDB_CLIENT_SECRET) {
    return sendError(res, 500, 'IGDB credentials are not configured on the server.');
  }

  var query = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  var id = typeof req.query.id === 'string' ? req.query.id : '';
  var franchiseId = typeof req.query.franchise === 'string' ? req.query.franchise : '';
  var body;

  if (franchiseId) {
    if (!/^\d+$/.test(franchiseId)) return sendError(res, 400, 'Invalid game ID.');
    try {
      var franToken = await getAccessToken();
      return await handleFranchise(res, franToken, franchiseId);
    } catch (ferr) {
      console.error('IGDB franchise lookup failed:', ferr);
      return sendError(res, 502, 'Could not fetch franchise info.');
    }
  }

  if (id) {
    if (!/^\d+$/.test(id)) return sendError(res, 400, 'Invalid game ID.');
    body = 'fields name, first_release_date, cover.image_id, genres.name, involved_companies.company.name, involved_companies.developer, involved_companies.publisher, collections.name; where id = ' + id + '; limit 1;';
  } else {
    if (query.length < 2 || query.length > 100) {
      return sendError(res, 400, 'Search must be between 2 and 100 characters.');
    }
    body = 'search "' + escapeSearch(query) + '"; fields name, first_release_date, cover.image_id, genres.name, involved_companies.company.name, involved_companies.developer, involved_companies.publisher, collections.name; limit 8;';
  }

  try {
    var accessToken = await getAccessToken();
    var response = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Client-ID': process.env.IGDB_CLIENT_ID,
        'Authorization': 'Bearer ' + accessToken,
        'Content-Type': 'text/plain'
      },
      body: body
    });

    if (!response.ok) {
      return sendError(res, 502, 'IGDB request failed (' + response.status + ').');
    }

    var games = await response.json();
    var results = games.filter(function(game) { return game && game.name; }).map(mapGame);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(id ? (results[0] || null) : { results: results });
  } catch (error) {
    console.error('IGDB API request failed:', error);
    return sendError(res, 502, 'Could not reach IGDB. Please try again.');
  }
};
