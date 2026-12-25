// TMDB API wrapper for movie and series search and details
window.AppTMDB = {

  _fetch: function(endpoint) {
    var url = APP_CONFIG.tmdb.baseUrl + endpoint
      + (endpoint.indexOf('?') > -1 ? '&' : '?')
      + 'api_key=' + APP_CONFIG.tmdb.key;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tid = ctrl ? setTimeout(function() { ctrl.abort(); }, 12000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(function(r) {
      if (tid) clearTimeout(tid);
      if (!r.ok) throw new Error('TMDB error ' + r.status);
      return r.json();
    }, function(err) {
      if (tid) clearTimeout(tid);
      throw err;
    });
  },

  searchMovies: function(query) {
    return this._fetch(
      '/search/movie?query=' + encodeURIComponent(query)
    ).then(function(data) {
      return (data.results || [])
        .filter(function(r) { return r.title; })
        .slice(0, 8)
        .map(function(r) {
          return {
            tmdbId: r.id,
            title: r.title,
            releaseYear: r.release_date
              ? r.release_date.slice(0, 4) : '',
            poster: r.poster_path || null,
            backdrop: r.backdrop_path || null,
            type: 'movie'
          };
        });
    });
  },

  searchSeries: function(query) {
    return this._fetch(
      '/search/tv?query=' + encodeURIComponent(query)
    ).then(function(data) {
      return (data.results || [])
        .filter(function(r) { return r.name; })
        .slice(0, 8)
        .map(function(r) {
          return {
            tmdbId: r.id,
            title: r.name,
            releaseYear: r.first_air_date
              ? r.first_air_date.slice(0, 4) : '',
            poster: r.poster_path || null,
            backdrop: r.backdrop_path || null,
            type: 'series'
          };
        });
    });
  },

  _tvCache: {},

  _fetchTV: function(tmdbId) {
    if (this._tvCache[tmdbId]) return Promise.resolve(this._tvCache[tmdbId]);
    var self = this;
    return this._fetch('/tv/' + tmdbId).then(function(data) {
      self._tvCache[tmdbId] = data;
      return data;
    });
  },

  getMovieDetails: function(tmdbId) {
    return this._fetch('/movie/' + tmdbId + '?append_to_response=credits')
      .then(function(data) {
        var crew = (data.credits && data.credits.crew) || [];
        var dir = crew.filter(function(c) { return c.job === 'Director'; })[0];
        var countries = (data.production_countries || [])
          .map(function(c) { return c && (c.name || c.iso_3166_1); })
          .filter(Boolean).slice(0, 3);
        return {
          runtime: data.runtime || 90,
          genres: (data.genres || []).map(function(g) { return g.name; }),
          backdrop: data.backdrop_path || null,
          director: dir && dir.name ? dir.name : null,
          collection: data.belongs_to_collection && data.belongs_to_collection.name
            ? data.belongs_to_collection.name : null,
          collectionId: data.belongs_to_collection && data.belongs_to_collection.id
            ? data.belongs_to_collection.id : null,
          countries: countries
        };
      });
  },

  getSeriesSeasons: function(tmdbId) {
    return this._fetchTV(tmdbId)
      .then(function(data) {
        var seasons = (data.seasons || [])
          .filter(function(s) {
            return s.season_number > 0;
          })
          .map(function(s) {
            return {
              seasonNumber: s.season_number,
              seasonName: s.name,
              poster: s.poster_path || null,
              episodeCount: s.episode_count || 0,
              airYear: s.air_date
                ? s.air_date.slice(0, 4) : ''
            };
          });
        seasons._genres = (data.genres || []).map(function(g) { return g.name; });
        seasons._backdrop = data.backdrop_path || null;
        return seasons;
      });
  },

  getSeasonRuntime: function(seriesId, seasonNumber) {
    return this._fetch(
      '/tv/' + seriesId + '/season/' + seasonNumber
    ).then(function(data) {
      var episodes = (data.episodes || [])
        .filter(function(e) {
          return e.runtime && e.runtime > 0;
        });
      var avg = episodes.length > 0
        ? Math.round(
            episodes.reduce(function(s, e) {
              return s + e.runtime;
            }, 0) / episodes.length
          )
        : 30;
      return avg;
    });
  },

  getSeriesGenres: function(tmdbId) {
    return this._fetchTV(tmdbId)
      .then(function(data) {
        return (data.genres || []).map(function(g) {
          return g.name;
        });
      });
  },

  getSeriesDetails: function(tmdbId) {
    return this._fetchTV(tmdbId).then(function(data) {
      var countries = (data.production_countries && data.production_countries.length)
        ? data.production_countries.map(function(c) { return c && (c.name || c.iso_3166_1); }).filter(Boolean).slice(0, 3)
        : (data.origin_country || []).slice(0, 3);
      return {
        genres: (data.genres || []).map(function(g) { return g.name; }),
        countries: countries,
        backdrop: data.backdrop_path || null
      };
    });
  }

};