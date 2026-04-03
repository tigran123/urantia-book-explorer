if (getCookie('expcpanel') == '0') $('#explorer_control').addClass('hidden');

function is_toc_autoexpand_enabled() {
   return $('#toc_autoexpand').is(':checked');
}

var active_column = localStorage.getItem("active_column");
var current_paragraph = localStorage.getItem("current_paragraph") || '.U0_0_1'; // TODO: 20200815 Al
if (active_column == undefined) {
   active_column = 'col1';
   localStorage.setItem("active_column", active_column);
}
$('#' + active_column + 'hdr').css('border', 'solid darkblue 2px');
coltxtsw(active_column).css('border', 'solid darkblue 2px');

var colpaper_map = {'col1': 0, 'col2': 0, 'col3': 0, 'col4': 0};
var col_paragraph = {'col1': null, 'col2': null, 'col3': null, 'col4': null};
var toc_search_index = {};
var toc_search_limit = 120;

function normalize_toc_text(value) {
   return (value || '').toLocaleLowerCase();
}

function escape_html(value) {
   return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
}

function toc_number_from_href(href) {
   var match = /U(\d{1,3})_(\d{1,2})_(\d{1,3})/.exec(href || '');
   if (!match) return '';
   var paper = parseInt(match[1], 10);
   var section = parseInt(match[2], 10);
   var item = parseInt(match[3], 10);
   if (paper === 0) return '';
   if (section === 0) return '' + paper;
   if (item === 0) return paper + '.' + section;
   return paper + '.' + section + '.' + item;
}

function extract_toc_entry_number(title, href) {
   var href_number = toc_number_from_href(href);
   if (href_number) return href_number;
   var match = (title || '').match(/^\s*(\d+(?:\.\d+)*)\b/);
   return match ? match[1] : '';
}

function escape_regex(value) {
   return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function strip_toc_leading_number(title, number) {
   var text = (title || '').replace(/\s+/g, ' ').trim();
   if (!text || !number) return text;

   var variants = [number];
   var number_parts = number.split('.');
   if (number_parts.length > 1) {
      variants.push(number_parts.slice(1).join('.'));
      variants.push(number_parts[number_parts.length - 1]);
   }

   var seen = {};
   variants = variants.filter(function(v) {
      if (!v || seen[v]) return false;
      seen[v] = true;
      return true;
   }).sort(function(a, b) { return b.length - a.length; });

   variants.forEach(function(v) {
      var re = new RegExp('^\\s*' + escape_regex(v) + '\\s*[.)-]?\\s+', 'u');
      text = text.replace(re, '');
   });

   return text;
}

function highlight_toc_match(text, query) {
   var source = text || '';
   if (!query) return escape_html(source);
   var q = query.trim();
   if (!q) return escape_html(source);

   var source_lc = source.toLocaleLowerCase();
   var query_lc = q.toLocaleLowerCase();
   var qlen = query_lc.length;
   if (!qlen) return escape_html(source);

   var out = '';
   var start = 0;
   while (start < source.length) {
      var hit = source_lc.indexOf(query_lc, start);
      if (hit === -1) {
         out += escape_html(source.slice(start));
         break;
      }
      out += escape_html(source.slice(start, hit));
      out += '<mark class="toc_search_hit">' + escape_html(source.slice(hit, hit + qlen)) + '</mark>';
      start = hit + qlen;
   }
   return out;
}

function hide_toc_search_results() {
   $('#toc_search_results').addClass('hidden').empty();
}

function is_toc_search_active() {
   return document.activeElement === $('#toc_search').get(0);
}

function build_toc_search_index(col) {
   var $toc_container = $('#' + col + 'toc');
   var $toc = $toc_container.find('.toc').first();
   var entries = [];

   if ($toc.length === 0) {
      toc_search_index[col] = entries;
      return;
   }

   $toc.find('li').each(function() {
      var $li = $(this);
      var $a = $li.children('a').first();
      if ($a.length === 0) return;

      var title = $a.text().replace(/\s+/g, ' ').trim();
      var href = $a.attr('href') || '';
      if (!title || !href) return;

      var author = $('<div/>').html($li.attr('title') || '').text().replace(/\s+/g, ' ').trim();
      var number = extract_toc_entry_number(title, href);
      var context_parts = $li.parentsUntil($toc, 'li').map(function() {
         return $(this).children('a').first().text().replace(/\s+/g, ' ').trim();
      }).get().reverse().filter(function(v) { return v !== ''; });

      entries.push({
         col: col,
         href: href,
         title: title,
         number: number,
         author: author,
         context: context_parts.join(' > '),
         search_title: normalize_toc_text(title),
         search_number: normalize_toc_text(number),
         search_author: normalize_toc_text(author)
      });
   });

   toc_search_index[col] = entries;
}

function toc_find_by_href($toc, href) {
   if (!href) return $();
   // Prefer lookup by CSS class (unique per entry, avoids ambiguity with part titles)
   if (href.charAt(0) === '.') {
      var $by_class = $toc.find('a.' + href.substring(1)).first();
      if ($by_class.length > 0) return $by_class;
   }
   var escaped = href.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
   return $toc.find('a[href="' + escaped + '"]').first();
}

function get_effective_paragraph(col) {
   return col_paragraph[col] || current_paragraph || null;
}

// Cache for last highlighted TOC element per column, to avoid full DOM scan on removal
var _toc_current_cache = {};

function _is_parent_expanded($li) {
   var dominated = true;
   $li.parents('li').each(function() {
      if (!$(this).hasClass('expanded')) { dominated = false; return false; }
   });
   return dominated;
}

function _highlight_toc_item_sync(options) {
   options = options || {};
   var auto_expand = is_toc_autoexpand_enabled();
   var should_expand = typeof options.expand === 'boolean' ? options.expand : auto_expand;
   var should_scroll = typeof options.scroll === 'boolean' ? options.scroll : auto_expand;
   var para = get_effective_paragraph(active_column);
   if (!para) return;
   var $toc_container = $('#' + active_column + 'toc');
   var $toc = $toc_container.find('.toc').first();
   if ($toc.length === 0) return;

   // Remove previous highlight using cache instead of full DOM scan
   var $prev = _toc_current_cache[active_column];
   if ($prev && $prev.length > 0) {
      $prev.removeClass('toc-current toc-current-highlight toc-current-active');
   }

   // Find the link with matching href (cascading: paragraph → section → paper)
   var $target = toc_find_by_href($toc, para);
   var paper_href = null;

   if ($target.length === 0) {
      var match = para.match(/\.U(\d{1,3})_(\d{1,2})_/);
      if (match) {
         var section_href = '.U' + match[1] + '_' + match[2] + '_0';
         $target = toc_find_by_href($toc, section_href);
      }
   }

   if ($target.length === 0) {
      var match = para.match(/\.U(\d{1,3})_/);
      if (match) {
         paper_href = '.U' + match[1] + '_0_1';
         $target = toc_find_by_href($toc, paper_href);
      }
   }

   if ($target.length > 0) {
      _toc_current_cache[active_column] = $target;
      $target.addClass('toc-current toc-current-active');

      // Only call bonsai expandTo if parents are not already expanded
      var $li = $target.closest('li');
      if (should_expand && !_is_parent_expanded($li)) {
         $toc.bonsai('expandTo', $li);
      }

      // Scroll to paper level (reuse paper_href if already computed)
      if (should_scroll) {
         if (!paper_href) {
            var match = para.match(/\.U(\d{1,3})_/);
            if (match) paper_href = '.U' + match[1] + '_0_1';
         }
         if (paper_href) {
            var $paper_target = toc_find_by_href($toc, paper_href);
            $toc_container.scrollTo($paper_target.length > 0 ? $paper_target : $target, 0);
         } else {
            $toc_container.scrollTo($target, 0);
         }
      }

      setTimeout(function() {
         $target.removeClass('toc-current-active');
      }, 1000);
   } else {
      _toc_current_cache[active_column] = null;
   }
}

var _highlight_raf_id = 0;

function highlight_current_toc_item(options) {
   // Debounce via requestAnimationFrame — only run once per frame
   if (_highlight_raf_id) cancelAnimationFrame(_highlight_raf_id);
   _highlight_raf_id = requestAnimationFrame(function() {
      _highlight_raf_id = 0;
      _highlight_toc_item_sync(options);
   });
}

function focus_toc_result(col, href) {
   var $toc_container = $('#' + col + 'toc');
   var $toc = $toc_container.find('.toc').first();
   if ($toc.length === 0) return;

   var $target = toc_find_by_href($toc, href);
   if ($target.length === 0) return;

   var $li = $target.closest('li');
   if (!_is_parent_expanded($li)) {
      $toc.bonsai('expandTo', $li);
   }
   $toc.find('a.toc-search-focus').removeClass('toc-search-focus');
   $target.addClass('toc-search-focus');
   setTimeout(function() { $target.removeClass('toc-search-focus'); }, 1600);
   $toc_container.scrollTo($target, get_delay());
   $target.trigger('click');
}

function render_toc_search_results() {
   if (!is_toc_search_active()) {
      hide_toc_search_results();
      return;
   }

   if ($('#col0hdr').hasClass('hidden')) {
      hide_toc_search_results();
      return;
   }

   var query = $('#toc_search').val().trim();
   if (!query) {
      hide_toc_search_results();
      return;
   }

   if (!active_column) {
      hide_toc_search_results();
      return;
   }

   if (!toc_search_index[active_column]) {
      build_toc_search_index(active_column);
   }

   var entries = toc_search_index[active_column] || [];
   var query_lc = normalize_toc_text(query);
   var results = entries.filter(function(entry) {
      return entry.search_title.indexOf(query_lc) !== -1
         || entry.search_number.indexOf(query_lc) !== -1
         || entry.search_author.indexOf(query_lc) !== -1;
   });

   if (results.length === 0) {
      $('#toc_search_results').html('<div class="toc_search_empty">No matches found</div>').removeClass('hidden');
      return;
   }

   var limited = results.slice(0, toc_search_limit);
   var html = ['<ul class="toc_search_list">'];
   limited.forEach(function(entry) {
      var title_display = strip_toc_leading_number(entry.title, entry.number) || entry.title;
      var number_html = entry.number ? '<span class="toc_search_number">' + highlight_toc_match(entry.number, query) + '</span>' : '';
      var author_html = entry.author ? '<div class="toc_search_meta">' + highlight_toc_match(entry.author, query) + '</div>' : '';
      var context_html = entry.context ? '<div class="toc_search_context">' + escape_html(entry.context) + '</div>' : '';
      html.push(
         '<li class="toc_search_item">'
         + '<a class="toc_search_link" href="javascript:void(0)" data-col="' + entry.col + '" data-href="' + entry.href + '">'
         + '<div class="toc_search_main">' + number_html + '<span class="toc_search_title">' + highlight_toc_match(title_display, query) + '</span></div>'
         + author_html
         + context_html
         + '</a>'
         + '</li>'
      );
   });
   html.push('</ul>');

   if (results.length > toc_search_limit) {
      html.push('<div class="toc_search_more">Showing first ' + toc_search_limit + ' matches</div>');
   }

   $('#toc_search_results').html(html.join('')).removeClass('hidden');
   $('#toc_search_results').css('resize', 'horizontal');
}

$('#toc_search').on('input', function() {
   render_toc_search_results();
});

$('#toc_search').on('focus', function() {
   if ($(this).val().trim()) render_toc_search_results();
});

$('#toc_search').on('keydown', function(event) {
   if (event.which === 27) {
      hide_toc_search_results();
      return;
   }
   if (event.which === 13) {
      var $first = $('#toc_search_results .toc_search_link').first();
      if ($first.length) {
         event.preventDefault();
         $first.trigger('click');
      }
   }
});

$(document).on('mousedown', function(event) {
   if ($(event.target).closest('#toc_search_wrap').length === 0) hide_toc_search_results();
});

$('#toc_search_results').on('click', '.toc_search_link', function(event) {
   event.preventDefault();
   var col = $(this).data('col') || active_column;
   var href = $(this).data('href');
   if (!href) return;
   hide_toc_search_results();
   focus_toc_result(col, href);
});

$('.scrollable').scrollSync();

function get_visible_text_headers() {
   return $('.txthdr').filter(function() {
      return !$(this).hasClass('hidden');
   });
}

function refresh_scrollsync_toggle_visibility() {
   $('.txthdr .scrollsync-edge-left, .txthdr .scrollsync-edge-right').addClass('hidden');

   var $visible_text_headers = get_visible_text_headers();
   var count = $visible_text_headers.length;
   if (count < 2) return;

   $visible_text_headers.each(function(idx) {
      var $hdr = $(this);
      if (idx > 0) {
         $hdr.find('.scrollsync-edge-left').removeClass('hidden');
      }
      if (idx < count - 1) {
         $hdr.find('.scrollsync-edge-right').removeClass('hidden');
      }
   });
}

function set_scrollsync(enabled) {
   var is_enabled = enabled ? 1 : 0;
   $('#scrollsync').prop('checked', is_enabled == 1);
   $('.scrollsync-edge-toggle')
      .removeClass('sync-on sync-off')
      .addClass(is_enabled == 1 ? 'sync-on' : 'sync-off')
      .attr('aria-pressed', is_enabled == 1 ? 'true' : 'false');
   if (is_enabled == 1) {
      $('.coltxt').addClass('scrollable');
      document.cookie = 'scrollsync=1; expires=Fri, 31 Dec 9999 23:59:59 GMT';
   } else {
      $('.coltxt').removeClass('scrollable');
      document.cookie = 'scrollsync=0; expires=Fri, 31 Dec 9999 23:59:59 GMT';
   }
}

set_scrollsync($('#scrollsync').is(':checked'));
refresh_scrollsync_toggle_visibility();

$('#scrollsync').change(function() { set_scrollsync($(this).is(':checked')); });
$('.txthdr').on('click', '.scrollsync-edge-toggle', function(e) {
   e.preventDefault();
   set_scrollsync(!$('#scrollsync').is(':checked'));
});

$('.buttons').button();
set_scrollsync($('#scrollsync').is(':checked'));
refresh_scrollsync_toggle_visibility();

$('#tabs').tabs({
   activate: function(event, ui) {
      var hash = ui.newPanel.attr('id');
      var scrollTop = $(window).scrollTop(); // save current scroll position
      location.hash = hash == 'tab_home' ? '' : hash;//#tab_home
      $(window).scrollTop(scrollTop); // keep scroll at current position
   }
});

$('.cookieBubble').cookieBubble({
   cookieMaxAge:7777,
   iconColor:'#ffa500',
   buttonColor: '#000',
   buttonRadius:'3px'
});

$('.colsw').on('click', function() {
   var col = $(this).attr('id').replace('rad','');
   toggle_active_column(col);
});

function coltxtsw(name) { return $('#' + name + 'rad'); }

$('.coltxtsw').on('click', function() {
   var col = $(this).attr('id').replace('rad','');
   if (col == active_column) return;
   var $col_block = $('.' + col);
   var was_hidden = $col_block.hasClass('hidden');
   $('#' + active_column + 'toc').addClass('hidden');
   coltxtsw(active_column).removeAttr('style');
   if (was_hidden) {
      $col_block.removeClass('hidden');
      $('.colclose').removeClass('hidden');
      localStorage.setItem(col, 1);
   }
   active_column = col;
   col_paragraph[col] = current_paragraph;
   localStorage.setItem("active_column", active_column);
   var mod_idx = $('#' + col + 'mod').val();
   load_notes(mod_idx);
   $('#' + col + 'toc').removeClass('hidden');
   $('.txthdr').css('border', 'solid darkgrey 2px');
   $('#' + col + 'hdr').css('border', 'solid darkblue 2px');
   $(this).css('border', 'solid darkblue 2px');
   if (was_hidden) {
      $('#max_width').click();
      refresh_scrollsync_toggle_visibility();
   }
   if (is_toc_search_active()) render_toc_search_results();
   // Column switch respects the user setting for TOC auto-expand.
   highlight_current_toc_item();
});

//Параллельная подсветка заголовков колонок и кнопок управления
$("#col0hdr").hover(function(){$("#col0rad").toggleClass("col0sw");});
$("#col1hdr").hover(function(){$("#col1rad").toggleClass("col1sw");});
$("#col2hdr").hover(function(){$("#col2rad").toggleClass("col2sw");});
$("#col3hdr").hover(function(){$("#col3rad").toggleClass("col3sw");});
$("#col4hdr").hover(function(){$("#col4rad").toggleClass("col4sw");});
$("#col5hdr").hover(function(){$("#col5rad").toggleClass("col5sw");});
$("#col6hdr").hover(function(){$("#col6rad").toggleClass("col6sw");});

$("#col0rad").hover(function(){$("#col0hdr").toggleClass("col0sw");});
$("#col1rad").hover(function(){$("#col1hdr").toggleClass("col1sw");});
$("#col2rad").hover(function(){$("#col2hdr").toggleClass("col2sw");});
$("#col3rad").hover(function(){$("#col3hdr").toggleClass("col3sw");});
$("#col4rad").hover(function(){$("#col4hdr").toggleClass("col4sw");});
$("#col5rad").hover(function(){$("#col5hdr").toggleClass("col5sw");});
$("#col6rad").hover(function(){$("#col6hdr").toggleClass("col6sw");});

$('.colmod').selectmenu({
   change: function(event, ui) {
      var col = $(this).attr('id').replace('mod', '');
      var mod_idx = ui.item.value;
      var paper = colpaper_map[col];
      var filename = 'text/' + mod_idx + '/p' + ("000" + paper).slice(-3) + '.html';
      $('#' + col + 'txt').load(filename, function(response, status, xhr) {
         if (status == 'error') location.reload(); // reload is needed to show the empty column if the load fails
      });
      if (col == active_column) load_notes(mod_idx);
      $('#' + col + 'toc').load('text/' + mod_idx + '/toc.html', function() {
         var toc = $(this).find('.toc');
         toc.bonsai();
         $('#' + col + 'title').html(toc.find('.U' + paper + '_0_1').html());
         build_toc_search_index(col);
         if (col == active_column) render_toc_search_results();
         localStorage.setItem(col + 'mod', mod_idx);
         if (!$('#tooltips').is(':checked')) { $(document).tooltip('option', 'disabled', true); }
      });
   },
   width: 228
}).each(function() {
   var cnum = $(this).attr('id').replace(/col([0-9][0-9]*)mod/,'$1');
   var mod_idx = localStorage.getItem('col' + cnum + 'mod');
   if (mod_idx == undefined) {
      switch(+cnum) {
         case 1: mod_idx = 1; break;
         case 2: mod_idx = 25; break;
         case 3: mod_idx = 23; break;
         case 4: mod_idx = 5; break;
         default: mod_idx = 1; break;
      }
   }
   $(this).val(mod_idx).selectmenu('refresh');
});

$('.coltxttitle').click(function(e) { coltxtsw(e.currentTarget.id.replace('title','')).click(); });

$('.coltxt').each(function() {
   var col = $(this).attr('id').replace('txt', '');
   var toc_id = '#' + col + 'toc';
   var mod_idx = $('#' + col + 'mod').val();
   var paper = colpaper_map[col];
   $(this).load('text/' + mod_idx + '/p' + ("000" + paper).slice(-3) + '.html');
   if (col == active_column) load_notes(mod_idx);
   $(toc_id).load('text/' + mod_idx + '/toc.html', function() {
      var toc = $(this).find('.toc');
      toc.bonsai();
      $('#' + col + 'title').html(toc.find('.U' + paper + '_0_1').html());
      build_toc_search_index(col);
      highlight_current_toc_item();
      if (active_column == col) $(toc_id).removeClass('hidden');
      if (active_column == col) render_toc_search_results();
      if (!$('#tooltips').is(':checked')) { $(document).tooltip('option', 'disabled', true); }
   });
});


Storage.prototype.setObj = function(key, obj) {
   return this.setItem(key, JSON.stringify(obj))
}
Storage.prototype.getObj = function(key, default_val) {
   var JSONparce = JSON.parse(this.getItem(key));
   return typeof default_val !== 'undefined' ?  (JSONparce == null ? default_val : JSONparce) : JSONparce;
}

function getSearchHistory(){
   var availableHistory = localStorage.getObj('_searches',[]);
   availableHistory = Array.isArray(availableHistory) == true ? availableHistory : [];
   availableHistory = availableHistory.map(function(value){
      if (!Array.isArray(value)) { //для ранее сохраненных элементов истории возвращаем массив с предустановленной строкой параметров
         return [value,'?p=0&m=all&i=1&t='+encodeURIComponent(value)];
      } else {
         return value;
      }
   });
   return availableHistory;
};

function UpdateSearchHistoryCombo(){
   var availableHistory = getSearchHistory();
   availableHistory = Array.isArray(availableHistory) == true ? availableHistory.reverse() : availableHistory;
   $('#combobox').empty();
   availableHistory.map(function(value){$(new Option(value[0],value[1])).appendTo($('#combobox'));});
};

UpdateSearchHistoryCombo();

function GetSearchOptionsQuerySrt(text){
   var mod_idx      = $('#' + active_column + 'mod').val();
   var encode_text  = encodeURIComponent(text);
   var search_part  = '&search_part='  + $('#search_part').val();
   var search_mode  = $('#search_mode').val();
   var ajax_search_req = "search_" + search_mode + ".php" + "?text=" + encode_text + "&mod_idx=" + mod_idx + "&ic=" + ic + search_part;
   var url_search_req  = ''
   + '?p=' + $('#search_part').val()        //в какой части ищем
   + '&m=' + search_mode                    //режим (все слова, точный, любое слово)
   + '&l=' + mod_idx                        //номер текста (mod_idx)
   + '&i=' + ic                             //регистрозависимость
   + '&t=' + encode_text;                   //текст, который ищем
   var ret = Object();
   ret.url_search_req  = url_search_req;
   ret.ajax_search_req = ajax_search_req;
   return ret;
};

function SetSearchOptions(queryString){
   if (queryString == null) return;
   let params = new URLSearchParams(queryString);
   var p = parseInt(params.get("p")); // search_part
   var m = params.get("m");           // search_mode
   var l = parseInt(params.get("l")); // text (mod_idx)
   ic    = parseInt(params.get("i")); // ic
   var t = decodeURIComponent(params.get("t"));// search_text

   //Валидация значений
   p = p>=0 && p<5 ? p : 0;
   m = m == 'all' || m == 'exact' || m == 'any' ? m : 'all';
   ic = ic == 0 || ic == 1 ? ic : 1;
   l = $('#col1mod option[value=' + l + ']').length == 1 ? l : 1;     //Пусть l=23. Тогда $('#col1mod option[value=23]').length вернет 1, если в списке есть текст с таким номером. Иначе при любом другом варианте установим первый текст.

   $('#ic_lab').html(ic ? 'a = A' : 'a &#8800; A');

   var col_with_t = $('.txthdr').not('.hidden').has('.colmod').has('option[value="'+l+'"]:selected').first().attr('id'); //колонка с нужным нам текстом
   var col_hidd = $('.txthdr.hidden').first().attr('id');             //первая спрятанная
   var col = (col_with_t || col_hidd || 'col1hdr').replace('hdr',''); //если колонки с текстом нет, берем первую спрятанную, иначе - первую

   $('#' + col + 'mod').val(l).selectmenu('refresh');
   var mod_idx = l;
   var paper = colpaper_map[col];
   coltxtsw(col).click();
   $('#' + col + 'txt').load('text/' + mod_idx + '/p' + ("000" + paper).slice(-3) + '.html');
   load_notes(mod_idx);
   $('#' + col + 'toc').load('text/' + mod_idx + '/toc.html', function() {
      var toc = $(this).find('.toc');
      toc.bonsai();
      $('#' + col + 'title').html(toc.find('.U' + paper + '_0_1').html());
      build_toc_search_index(col);
      highlight_current_toc_item();
      if (col == active_column) render_toc_search_results();
      localStorage.setItem(col + 'mod', mod_idx);
      if (!$('#tooltips').is(':checked')) { $(document).tooltip('option', 'disabled', true); }
   });

   $('#search_part').val(p).selectmenu('refresh');
   $('#search_mode').val(m).selectmenu('refresh');
   $('#search_text').val(t);
};

$('#search_part').selectmenu({change: function() { $('#search_text').focus(); }, width: 140});
$('#search_mode').selectmenu({change: function() { $('#search_text').focus(); }, width: 140});

$(document).tooltip({ content: function () { return this.getAttribute("title"); }, }); /* this enables html in tooltips */
$('#tooltips').change(function() {
   if ($(this).is(':checked')) {
      $(document).tooltip('option', 'disabled', false);
      document.cookie = 'tooltips=1; expires=Fri, 31 Dec 9999 23:59:59 GMT';
   } else {
      $(document).tooltip('option', 'disabled', true);
      document.cookie = 'tooltips=0; expires=Fri, 31 Dec 9999 23:59:59 GMT';
   }
});

$("#shortcontext_lenght").focusout(function(){
   var value = parseInt($(this).val());
   if (value > 100) $(this).val(100);
   if (value < 0)   $(this).val(0);
});

$('#expcpanel').change(function() {
   document.cookie = 'expcpanel=' + ($(this).is(':checked') ? 1 : 0) + '; expires=Fri, 31 Dec 9999 23:59:59 GMT';
   $('#explorer_control').toggleClass('hidden');
   $('#max_height').click();
});

$('#animations').change(function() {
   document.cookie = 'animations=' + ($(this).is(':checked') ? 1 : 0) + '; expires=Fri, 31 Dec 9999 23:59:59 GMT';
});

$('#toc_autoexpand').change(function() {
   document.cookie = 'toc_autoexpand=' + ($(this).is(':checked') ? 1 : 0) + '; expires=Fri, 31 Dec 9999 23:59:59 GMT';
   // Re-apply highlight immediately so TOC follows the new setting.
   highlight_current_toc_item();
});

$('#shortcontext_lenght').change(function() {
   document.cookie = 'shortcontext_lenght=' + parseInt($(this).val()) + '; expires=Fri, 31 Dec 9999 23:59:59 GMT';
});

$('input[type=radio][name="shortcontext"]').change(function() {
   document.cookie = 'shortcontext=' + parseInt($(this).val()) + '; expires=Fri, 31 Dec 9999 23:59:59 GMT';
});

$('#help').draggable();
$('#help_button').click(function(event) { $('#help').toggleClass('hidden'); });
$('#clear').click(function(event) { $('#search_text').val('').focus(); });

$('.toc_container,#search_results,#notes').on('click', 'a', function(e) {
   e.preventDefault();
   var href = $(this).attr('href');
   current_paragraph = href;
   col_paragraph[active_column] = href;
   localStorage.setItem("current_paragraph", current_paragraph);
   var fnpat = /U\d{1,3}_\d{1,2}_\d{1,3}_\d+/;
   if (fnpat.exec(href)) {
      var mod_idx = $('#' + active_column + 'mod').val();
      load_notes(mod_idx, function() { $('#notes').scrollTo(href, get_delay()); }, true);
   }
   else {
      var paper = href.replace(/.U([0-9][0-9]*)_.*_.*/,'$1');
      var $marks = $(this).parent().find('mark');
      var mark_opts = {"accuracy": "exact", "separateWordSearch": false, "acrossElements": true};

      $('.coltxt').each(function() {
         var сol = $(this).attr('id').replace('txt','');
         var $coltxt = $('#' + сol + 'txt');//active_column
         if ((!$('#scrollsync').is(':checked')) & (active_column != сol)) return;
         if (colpaper_map[сol] != paper) { /* need to load a different paper */
            var mod_idx = $('#' + сol + 'mod').val();
            $coltxt.load('text/' + mod_idx + '/p' + ("000" + paper).slice(-3) + '.html', function() {
               var title = $('#' + сol + 'toc').find('.toc').find('.U' + paper + '_0_1').html();
               $('#' + сol + 'title').html(title);
               colpaper_map[сol] = paper;
               $coltxt.scrollTo(href, get_delay());
               $marks.each(function() { $coltxt.mark($(this).text(), mark_opts); });
            });
         } else {
            $coltxt.scrollTo(href, get_delay());
            $marks.each(function(idx, el) { $coltxt.mark($(this).text(), mark_opts); });
         }
      });
      highlight_current_toc_item();
      var colclass = $('.' + active_column);
      if (colclass.hasClass('hidden')) { /* unhide the active text column, if necessary */
         colclass.removeClass('hidden');
         $('#max_width').click();
         $('#search_results').scrollTo(href, get_delay());
      }
   }
});

function col_scrollTo_paragraph(col,href){
   var paper = href.replace(/.U([0-9][0-9]*)_.*_.*/,'$1');
   var mod_idx = $('#' + col + 'mod').val();
   var $coltxt = $('#' + col + 'txt');
   if (colpaper_map[col] != paper) { /* need to load a different paper */
      $coltxt.load('text/' + mod_idx + '/p' + ("000" + paper).slice(-3) + '.html', function() {
         var title = $('#' + col + 'toc').find('.toc').find('.U' + paper + '_0_1').html();
         $('#' + col + 'title').html(title);
         colpaper_map[col] = paper;
         $coltxt.scrollTo(href, get_delay());
      });
   } else {
      $coltxt.scrollTo(href, get_delay());
   }
};

$('.coltxt').on('click', 'a', function(e) {
   e.preventDefault();
   var href = $(this).attr('href');
   current_paragraph = href;
   var click_col = $(e.delegateTarget).attr('id').replace('txt','');
   col_paragraph[click_col] = href;
   col_paragraph[active_column] = href;
   localStorage.setItem("current_paragraph", current_paragraph);
   var fnpat = /U\d{1,3}_\d{1,2}_\d{1,3}_\d+/;
   if (fnpat.exec(href)) {
      var mod_idx = $('#' + active_column + 'mod').val();
      load_notes(mod_idx, function() { $('#notes').scrollTo(href, get_delay()); }, true);
   }
   else {
      var this_column = e.delegateTarget;
      $('.coltxt').not(this_column).each(function() {
         var col = $(this).attr('id').replace('txt','');
         col_scrollTo_paragraph(col,href);
      });
      $(this_column).scrollTo(href, get_delay());
      highlight_current_toc_item();
   }
});

var selection_column = '';

$('.coltxt').bind('mouseup', function(e) {
   selection_column = $(e.delegateTarget).attr('id').replace('txt','');
});

$('.colupdown').click(function() {
   var coltxt = '#' + $(this).parent().attr('id').replace('hdr','txt').replace('col5txt','search_results').replace('col6txt','notes');
   offset = $(this).attr('name') == 'up' ? 0 : $(coltxt)[0].scrollHeight;
   $(coltxt).scrollTo(offset, get_delay());
});

$('.colclose').click(function() { toggle_active_column($(this).attr('id').replace('close','')); });

var ts = localStorage.getItem("ts");
if (ts == undefined) {
   ts = '16px';
   localStorage.setItem("ts", ts);
}
$('.coltxt,#search_results,#notes').css('font-size', ts);

$('#ts').selectmenu({
   change: function(event, ui) {
      var ts = ui.item.value;
      localStorage.setItem("ts", ts);
      $('.coltxt,#search_results,#notes').css('font-size', ts);
   },
   width: 90
});

$('#ts').val(ts).selectmenu('refresh');

function render_lang_option(icon, name, icon_only) {
   var $content = $('<span>').addClass('lang-option');
   $content.append(
      $('<img>')
         .addClass('lang-option-icon')
         .attr('src', icon)
         .attr('alt', name)
   );
   if (!icon_only) {
      $content.append($('<span>').addClass('lang-option-name').text(name));
   }
   return $content;
}

function render_compact_lang_flag() {
   var $selected = $('#lang_select option:selected');
   var icon = $selected.data('icon');
   var name = $selected.data('langName') || $selected.text();
   if (icon) {
      $('#lang_control .ui-selectmenu-text').empty().append(render_lang_option(icon, name, true));
   } else {
      console.error('Icon data is missing for the selected language.');
   }
}

function align_lang_menu_to_button() {
   var $button = $('#lang_control .ui-selectmenu-button');
   var $menu_list = $('#lang_select-menu');
   var $menu_wrapper = $menu_list.parent('.ui-selectmenu-menu');
   if ($button.length === 0 || $menu_list.length === 0 || $menu_wrapper.length === 0) {
      return;
   }

   var viewport_width = $(window).width();
   var gutter = 8;

   $menu_wrapper.css('width', 'auto');
   $menu_list.css('width', 'auto');

   var content_width = Math.ceil($menu_list.outerWidth());
   var min_width = Math.max(190, Math.ceil($button.outerWidth()));
   var max_width = Math.max(min_width, viewport_width - gutter * 2);
   var menu_width = Math.min(Math.max(content_width, min_width), max_width);

   var button_offset = $button.offset();
   if (button_offset == undefined) {
      return;
   }
   var button_right = button_offset.left + $button.outerWidth();
   var menu_left = Math.round(button_right - menu_width);

   menu_left = Math.max(gutter, Math.min(menu_left, viewport_width - menu_width - gutter));

   $menu_wrapper.css({
      width: menu_width + 'px',
      left: menu_left + 'px'
   });
   $menu_list.css({
      width: '100%',
      maxWidth: '100%'
   });
}

$('#lang_select').selectmenu({
   create: function(event, ui) {
      render_compact_lang_flag();
   },
   open: function(event, ui) {
      align_lang_menu_to_button();
   },
   select: function(event, ui) {
      setTimeout(render_compact_lang_flag, 0);
   },
   close: function(event, ui) {
      setTimeout(render_compact_lang_flag, 0);
   },
   change: function(event, ui) {
      var new_lang = ui.item.value;
      document.cookie = 'lang=' + new_lang + '; expires=Fri, 31 Dec 9999 23:59:59 GMT';
      render_compact_lang_flag();
      location.reload();
   },
   width: 60,
   position: {
      my: 'right top',
      at: 'right bottom',
      collision: 'fit'
   }
});

var lang_selectmenu = $('#lang_select').selectmenu('instance');
lang_selectmenu._renderButtonItem = function(item) {
   var $option = item.element || $('#lang_select option:selected');
   var icon = $option.data('icon');
   var name = $option.data('langName') || item.label || $option.text();
   var $content = $('<span>').addClass('ui-selectmenu-text');
   if (icon) {
      $content.append(render_lang_option(icon, name, true));
   } else {
      $content.text(name);
   }
   return $content;
};

lang_selectmenu._renderItem = function(ul, item) {
   var $option = item.element;
   var icon = $option.data('icon');
   var name = $option.data('langName') || item.label;
   return $('<li>').append(
      $('<div>').addClass('lang-option-row').append(render_lang_option(icon, name, false))
   ).appendTo(ul);
};

$('#lang_select').selectmenu('refresh');

render_compact_lang_flag();

$(window).on('resize', function() {
   var $menu_wrapper = $('#lang_select-menu').parent('.ui-selectmenu-menu');
   if ($menu_wrapper.is(':visible')) {
      align_lang_menu_to_button();
   }
});

$('#themes').selectmenu({
   change: function(event, ui) {
      document.cookie = 'theme=' + ui.item.value + '; expires=Fri, 31 Dec 9999 23:59:59 GMT';
      location.reload();
   },
   width: 150
});

$('#toc_expand_collapse').click(function(event) {
   var toc_id = $('#' + active_column + 'toc').find('.toc');
   $(toc_id).find('li.expanded').length != 0 ? $(toc_id).bonsai('collapseAll') : $(toc_id).bonsai('expandAll');
});

var ic = 1;

$('#ic').click(function(event) {
   ic = 1 - ic;
   $('#ic_lab').html(ic ? 'a = A' : 'a &#8800; A');
   $('#search_text').focus();
});

$('#max_height').click(function(event) {
   var ctl_height = $('#panels td').offset().top + 27;
   var data_height = $(window).height() - ctl_height;
   $('.data').height(data_height);
});

$('#max_width').click(function(event) {
   var $visible = $('.headers').not('.hidden');
   var ncolumns = $visible.length;
   if (ncolumns > 0) {
      var toc_max_width = 280; /* pixels. Increase this for a wider TOC column */
      var total_width = $(window).width();
      var column_width = total_width/ncolumns;
      var toc_column_width = column_width;
      if (!$('#col0hdr').hasClass('hidden') && column_width > toc_max_width) {
         toc_column_width = toc_max_width;
         if (ncolumns > 1) column_width = (total_width - toc_max_width)/(ncolumns - 1);
      }
      $visible.width(column_width);
      $('.toc_container,#col0hdr').width(toc_column_width);
   }
});

$('.colsize_controls').click();

$('.headers').each(function() {
   var col = $(this).attr('id').replace('hdr','');
   var visible = localStorage.getItem(col);
   if (visible == undefined) {
      visible = 1;
      localStorage.setItem(col, visible);
   }
   if (+visible === 0) toggle_active_column(col);
});

$('#search').click(function(event) {
   var html = $('#search_text').val().trim(); /* may contain html tags */
   var text = $('<div/>').html(html).text(); /* strip html tags, if any */
   if (!text) return;
   var availableHistory = getSearchHistory();
   var myMap = new Map(availableHistory);
   var o = GetSearchOptionsQuerySrt(text);
   var url_search_req = o.url_search_req;
   if (!myMap.has(text)) {
      myMap.set(text,url_search_req);
   } else {
      myMap.delete(text);
      myMap.set(text,url_search_req);
   }
   if (myMap.size>40) { //Ограничиваю 40-ка последними значениями
      var mapIter = myMap.keys();
      myMap.delete(mapIter.next().value);
   }
   localStorage.setObj('_searches',Array.from(myMap));
   UpdateSearchHistoryCombo();
   var mod_idx = $('#' + active_column + 'mod').val();
   var srt = /(\d{1,3}):(\d{1,2}).?(\d{1,3})?/; /* SRT ref 'Paper:Section.Paragraph' */
   var ref = srt.exec(text);
   if (ref) {
      var paper = ref[1];
      if (ref[3] == undefined) {
         if (ref[2] == 0)
            ref[3] = 1; /* beginning of the whole paper */
         else
             ref[3] = 0; /* section title */
      }
      var href = '.U' + paper + '_' + ref[2] + '_' + ref[3];
      col_scrollTo_paragraph(active_column,href);
   } else {
      if ($('.col5').hasClass('hidden')) toggle_active_column('col5');   //включаем колонку результатов, если была выключена

      $('#search_text').addClass('loading').prop('disabled', true);
      $('#search').button('disable');

      var search_req = o.ajax_search_req;
      $.ajax({url: search_req, dataType: 'json', success: function(data) {
         var json = JSON.parse(data);
         var _link = '' + location.pathname + url_search_req;
         $('#search_results').html(json.matches);
         $('#search_total').html('(' + json.match_count + '/' + json.par_count + ')<span class="ui-icon ui-icon-extlink"></span>');
         $('#col5title').wrap('<a href="'+_link+'"></a>');
         //$('#search_text').removeClass('loading').prop('disabled', false).val(json.text).focus();
         $('#search_text').removeClass('loading').prop('disabled', false);
         $('#search').button('enable');
         $('#' + active_column + 'txt').unmark();
      }, dataType: "html"});
   }
});

$(document).keydown(function(event) {
   var key = event.which, ctrl = event.ctrlKey, shift = event.shiftKey;
   //console.log("key=" + key);
   if (key == 112) { /* F1 */
      event.preventDefault();
      $('#help_button').click();
   } if (key == 13 && event.target.id == 'search_text') { /* ENTER in a search input box */
      event.preventDefault();
      $('#search').click();
   } else if (ctrl && key == 48) { /* Ctrl + 0 */
      event.preventDefault();
      toggle_active_column('col0');
   } else if (ctrl && shift && key == 49) { /* Ctrl + Shift + 1 */
      event.preventDefault();
      $('#col1rad').click();
   } else if (ctrl && key == 49) { /* Ctrl + 1 */
      event.preventDefault();
      toggle_active_column('col1');
   } else if (ctrl && shift && key == 50) { /* Ctrl + Shift + 2 */
      event.preventDefault();
      $('#col2rad').click();
   } else if (ctrl && key == 50) { /* Ctrl + 2 */
      event.preventDefault();
      toggle_active_column('col2');
   } else if (ctrl && shift && key == 51) { /* Ctrl + Shift + 3 */
      event.preventDefault();
      $('#col3rad').click();
   } else if (ctrl && key == 51) { /* Ctrl + 3 */
      event.preventDefault();
      toggle_active_column('col3');
   } else if (ctrl && shift && key == 52) { /* Ctrl + Shift + 4 */
      event.preventDefault();
      $('#col4rad').click();
   } else if (ctrl && key == 52) { /* Ctrl + 4 */
      event.preventDefault();
      toggle_active_column('col4');
   } else if (ctrl && key == 53) { /* Ctrl + 5 */
      event.preventDefault();
      toggle_active_column('col5');
   } else if (ctrl && key == 54) { /* Ctrl + 6 */
      event.preventDefault();
      toggle_active_column('col6');
   } else if (ctrl && key == 72) { /* Ctrl + H */
      event.preventDefault();
      $('#tabs_top').toggleClass('hidden');
      $('#max_height').click();
   } else if (ctrl && key == 66) { /* Ctrl + B */
      event.preventDefault();
      $('#max_width').click();
   } else if (ctrl && key == 77) { /* Ctrl + M */
      event.preventDefault();
      $('#max_height').click();
   } else if (ctrl && key == 69) { /* Ctrl + E */
      event.preventDefault();
      $('#expcpanel').click();
   } else if (ctrl && key == 83) { /* Ctrl + S */
      event.preventDefault();
      $('#search_control').toggleClass('hidden');
      $('#max_height').click();
   } else if (ctrl && key == 88) { /* Ctrl + X */
      event.preventDefault();
      seltext = window.getSelection().toString();
      if (seltext === '')
         $('#clear').click();
      else {
         $('#search_text').val(seltext);
         var saved_active_column = active_column;
         active_column = selection_column;
         var saved_search_mode = $('#search_mode').val();
         $('#search_mode').val('exact').selectmenu('refresh');
         $('#search').click();
         active_column = saved_active_column;
         $('#search_mode').val(saved_search_mode).selectmenu('refresh');
      }
   } else if (ctrl && key == 79) { /* Ctrl + O */
      event.preventDefault();
      $('#toc_expand_collapse').click();
   } else if (ctrl && key == 65) { /* Ctrl + A */
      event.preventDefault();
      $('#ic').click();
   } else if (ctrl && key == 80) { /* Ctrl + P */
      event.preventDefault();
      $('#tooltips').click();
   } else if (ctrl && shift && key == 75) {
      $('figure.private').show();
   } else if (ctrl && shift && key == 76) {
      $('figure.private').hide();
   } else return;
});

function getCookie(name) {
   var value = '; ' + document.cookie;
   var parts = value.split('; ' + name + '=');
   if (parts.length == 2) return parts.pop().split(';').shift();
   return "";
}

function toggle_active_column(col) {
   if (($('.headers').not('.hidden').length == 1) & (col == $('.headers').not('.hidden').attr('id').replace('hdr',''))) return;  // 20191029 Al Не даем закрыться последней колонке
   $('.' + col).toggleClass('hidden');
   if ($('#' + col + 'hdr').hasClass('hidden')) {
      localStorage.setItem(col, 0);
      if (active_column == col) {
         var newcol = $('.txthdr').not('.hidden').first().attr('id');
         if (newcol != undefined) {
            coltxtsw(newcol.replace('hdr','')).click();
         } else {
            coltxtsw(active_column).removeAttr('style');
            active_column = undefined;
         };
      }
   } else
      localStorage.setItem(col, 1);
   if ($('.headers').not('.hidden').length == 1)
      $('.colclose').addClass('hidden');
   else
      $('.colclose').removeClass('hidden');
   $('#max_width').click();
   refresh_scrollsync_toggle_visibility();
   render_toc_search_results();

   // Lazy-load notes when notes column becomes visible.
   if (col == 'col6' && !$('#col6hdr').hasClass('hidden') && active_column) {
      var active_mod_idx = $('#' + active_column + 'mod').val();
      load_notes(active_mod_idx, null, true);
   }
}

var _loaded_notes_mod_idx = null;

function load_notes(mod_idx, callback, force_load) {
   var force = !!force_load;
   var notes_hidden = $('#col6hdr').hasClass('hidden');

   // Skip heavy notes updates while notes column is hidden unless explicitly forced.
   if (notes_hidden && !force) {
      if (typeof callback === 'function') callback();
      return;
   }

   // Reuse already loaded notes for this text.
   if (_loaded_notes_mod_idx === String(mod_idx) && $('#notes').children().length > 0) {
      if (typeof callback === 'function') callback();
      return;
   }

   $('#notes').load('text/' + mod_idx + '/notes.html', function(text, status) {
      if (status === 'success') {
         _loaded_notes_mod_idx = String(mod_idx);
         var i, n=0;
         for (i=0; i < text.length; i++) if (text[i] == '\n') n++;
         $('#notes_total').html('(' + n + ')');
      }
      if (typeof callback === 'function') callback();
   });
}

function get_delay() {
   return $('#animations').is(':checked') ? 606 : 0;
}

function ContentLoaded() {
   var href = window.location.pathname.replace(/\//,'');
   var regex = /U(\d{1,3})_(\d{1,2})_(\d{1,3})_?\d*/;
   var ref = regex.exec(href);
   if (ref) {
      var paper = ref[1];
      if (ref[3] == undefined) {
         if (ref[2] == 0)
            ref[3] = 1; /* beginning of the whole paper */
         else
            ref[3] = 0; /* section title */
      }
      var href = '.U' + paper + '_' + ref[2] + '_' + ref[3];
      current_paragraph = href;
      col_paragraph[active_column] = href;
      localStorage.setItem("current_paragraph", current_paragraph);
      $('.txthdr').not('.hidden').each(function() {
         var col = $(this).attr('id').replace('hdr','');
         col_scrollTo_paragraph(col,href);
      });
      highlight_current_toc_item();
   }
   else{
      var queryString = window.location.search;
      if (queryString != '') {
         SetSearchOptions(queryString);
         $('#search').click();
      }else{ //Пустая строка параметров URL
         //SetSearchOptions($('#combobox').children(':selected').val());
         if (current_paragraph != '') { // TODO: 20200816 Al Переделать текущий параграф на массив: Колонка:ТекПарагр.
            $('.txthdr').not('.hidden').each(function() {
               var col = $(this).attr('id').replace('hdr','');
               col_scrollTo_paragraph(col,current_paragraph);
            });
         }
      }
   }
}

$.widget('custom.combobox', {
   _create: function() {
      this.wrapper = $('<span>')
      .addClass('custom-combobox')
      .insertAfter(this.element);

      this.element.hide();
      this._createAutocomplete();
      this._createShowAllButton();
   },

   _createAutocomplete: function() {
      var selected = this.element.children(':selected'),
      value = selected.val() ? selected.text() : '';

      this.input = $('<input>')
      .appendTo(this.wrapper)
      .val(value)
      .attr('title','')
      .attr('id','search_text')
      .attr('placeholder',INPUT_SEARCH_STRING)
      //.addClass("custom-combobox-input ui-widget ui-widget-content ui-state-default ui-corner-left")
      .autocomplete({
         delay: 0,
         minLength: 0,
         source: $.proxy(this,'_source')
      })
      .tooltip({
         classes: {
            'ui-tooltip': 'ui-state-highlight'
         }
      });

      this._on(this.input, {
      autocompleteselect: function(event,ui) {
         ui.item.option.selected = true;
         SetSearchOptions(ui.item.option.value);
         this._trigger('select',event, {
            item: ui.item.option
         });
      },

      });
   },

   _createShowAllButton: function() {
      var input = this.input,
      wasOpen = false;
      var lang = getCookie('lang');
      if (lang == 'ru') showall = 'Огласить весь список';
      else if (lang == 'ua') showall = 'Оголосити весь перелік';
      else if (lang == 'en') showall = 'Show all items';
      else if (lang == 'fr') showall = 'Afficher toutes les recherches précédentes';

      $('<a>')
      .attr('tabIndex', -1 )
      .attr('title', showall)
      .tooltip()
      .appendTo(this.wrapper)
      .button({
         icons: {
            primary: 'ui-icon-triangle-1-s'
         },
         text: false
      })
      .removeClass('ui-corner-all')
      .addClass('custom-combobox-toggle ui-corner-right')
      .on('mousedown', function() {
         wasOpen = input.autocomplete('widget').is(':visible');
      })
      .on('click', function() {
         input.trigger('focus');

         // Close if already visible
         if (wasOpen) {
            return;
         }

         // Pass empty string as value to search for, displaying all results
         input.autocomplete('search','');
      });
   },

   _source: function(request,response) {
      var matcher = new RegExp($.ui.autocomplete.escapeRegex(request.term),'i');
      response(this.element.children('option').map(function() {
      var text = $(this).text();
      if (this.value && (!request.term || matcher.test(text)) )
         return {
            label: text,
            value: text,
            option: this
         };
      }) );
   },

   _destroy: function() {
      this.wrapper.remove();
      this.element.show();
   }
});

$('#combobox').combobox();

setTimeout(ContentLoaded,1500);

document.addEventListener('DOMContentLoaded', function() {
   // Get references to the TOC search input and results container
   const tocSearch = document.getElementById('toc_search');
   const tocSearchResults = document.getElementById('toc_search_results');

   // Ensure both elements exist before proceeding
   if (tocSearch && tocSearchResults) {
      // Function to update the CSS variable for the TOC search results' width
      const updateWidth = () => {
         const width = window.getComputedStyle(tocSearch).width; // Get the current width of the search input
         tocSearchResults.style.setProperty('--toc-search-width', width); // Update the CSS variable
      };

      updateWidth(); // Set the initial width on page load

      // Update the width dynamically on window resize
      window.addEventListener('resize', updateWidth);
   }
});
