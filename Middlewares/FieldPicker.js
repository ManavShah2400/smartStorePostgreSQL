// A simple utility function to pick allowed fields from an object
const pickFields = (source, allowedFields) => {
    const result = {};
    for (let field of allowedFields) {
      if (source[field] !== undefined) {
        result[field] = source[field];
      }
    }
    return result;
  };
  
  module.exports = pickFields;
  