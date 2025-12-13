function parseGreatLakesInvoice(fullText) {
    const invoiceTotalMatch = fullText.match(/Total Invoice\s*\$([0-9,.]+)/);
    const totalInvoice = invoiceTotalMatch ? `$${invoiceTotalMatch[1]}` : null;

    const items = [];
    const lines = fullText.split('\n');

    const itemLineRegex = /^(\d{5,})\s+(\d+(?:pk)?\/[a-zA-Z0-9]+(?:\/[a-zA-Z0-9]+)?)/;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();

        const match = line.match(itemLineRegex);
        if (match) {
            const itemId = match[1];
            const sizePack = match[2];

            // Next non-empty line is item name
            let itemName = '';
            for (let j = i + 1; j < lines.length; j++) {
                const nextLine = lines[j].trim();
                if (
                    nextLine &&
                    !nextLine.startsWith('Ship') &&
                    !nextLine.startsWith('Cases') &&
                    !nextLine.match(/^\d{5,}/)
                ) {
                    itemName = nextLine;
                    i = j; // move main pointer past name line
                    break;
                }
            }

            // Look ahead for first $ price in next 5 lines
            let total = null;
            for (let k = i + 1; k < i + 6 && k < lines.length; k++) {
                const priceMatch = lines[k].match(/\$([0-9,.]{1,6})/);
                if (priceMatch) {
                    total = `$${priceMatch[1]}`;
                    break;
                }
            }

            // Only add item if name and total exist
            if (itemName && total) {
                items.push({
                    sizePack,
                    itemName,
                    total
                });
            }
        }
    }

    return { message: 'OCR result fetched', fullText, items, totalInvoice };
}

module.exports = { parseGreatLakesInvoice };

