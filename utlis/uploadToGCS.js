const { Storage } = require("@google-cloud/storage");
const path = require("path");

// Initialize Google Cloud Storage client
const storage = new Storage({
    keyFilename: process.env.GOOGLE_APPLICATION_CREDENTIALS,
});

// Upload file to your GCS bucket
const uploadFileToGCS = async (localFilePath, bucketName, destFileName) => {
    try {
        await storage.bucket(bucketName).upload(localFilePath, {
            destination: destFileName,
        });
        console.log("Upload successful:", destFileName);
    } catch (uploadErr) {
        console.error("Upload failed:", uploadErr);
        throw uploadErr;
    }

    console.log(`${localFilePath} uploaded to ${bucketName}`);
};

module.exports = uploadFileToGCS;
