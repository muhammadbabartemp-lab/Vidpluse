import sys
import json
try:
    from ddgs import DDGS
except ImportError:
    try:
        from duckduckgo_search import DDGS
    except ImportError:
        DDGS = None

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"success": False, "error": "Query required"}))
        return

    query = sys.argv[1]
    max_results = int(sys.argv[2]) if len(sys.argv) > 2 else 40

    try:
        with DDGS() as ddgs:
            raw_results = list(ddgs.images(query, max_results=max_results))
            
            watermarks = [
                'shutterstock', 'gettyimages', 'istockphoto', 'vecteezy', 'alamy',
                'adobestock', 'stock.adobe', 'dreamstime', 'depositphotos', '123rf',
                'pond5', 'bigstockphoto', 'canstockphoto', 'freepik.com/premium',
                'elements.envato'
            ]
            
            map_keywords = [
                'map', 'maps', 'cartography', 'locator-map', 'locator_map',
                'infographic', 'atlas', 'geography-map', 'world-map', 'country-map',
                'political-map', 'relief-map', 'vector-map', 'map-chart', 'subdivision'
            ]
            
            clean_results = []
            for r in raw_results:
                img_url = r.get('image', '')
                source_url = r.get('url', '')
                title = r.get('title', '')
                
                is_wm = False
                lower = (img_url + ' ' + source_url).lower()
                for wm in watermarks:
                    if wm in lower:
                        is_wm = True
                        break
                
                # Check and strictly block map images / cartography graphics
                is_map = False
                title_lower = title.lower()
                for mk in map_keywords:
                    # Match whole words in title or substrings in url
                    if f' {mk} ' in f' {title_lower} ' or f'{mk} of ' in title_lower or f'of {mk}' in title_lower or mk in lower:
                        is_map = true_mk = True
                        break
                
                # Skip if it's a map diagram/drawing
                if is_map:
                    continue
                
                clean_results.append({
                    "title": title,
                    "url": img_url,
                    "thumb": r.get('thumbnail', img_url),
                    "source": source_url,
                    "domain": r.get('source', ''),
                    "width": int(r.get('width', 0) or 0),
                    "height": int(r.get('height', 0) or 0),
                    "watermarked": is_wm
                })

            print(json.dumps({
                "success": True,
                "count": len(clean_results),
                "results": clean_results
            }))
    except Exception as e:
        print(json.dumps({"success": False, "error": str(e)}))

if __name__ == '__main__':
    main()
