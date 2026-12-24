#!/bin/sh
# Run after editing assets/site.*.css or assets/site.*.js, before committing.
# Renames each file after its content and updates every page, so browsers never mix old and new files.
cd "$(dirname "$0")" || exit 1
for ext in css js; do
  old=$(ls assets/site*.$ext); new="assets/site.$(shasum -a 256 "$old" | cut -c1-10).$ext"
  [ "$old" = "$new" ] || mv "$old" "$new"
  sed -i '' -E "s#/assets/site(\.[0-9a-f]{10})?\.$ext#/$new#g" ./*.html
done
