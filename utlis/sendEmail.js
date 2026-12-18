const nodemailer = require('nodemailer');

const sendEmail = async (to, subject, text) => {
  // Local development without mail settings: print the email instead of failing,
  // so staff invites and password resets can still be tested.
  if ((!process.env.EMAIL_USER || !process.env.EMAIL_PASS) && process.env.NODE_ENV !== 'production') {
    console.log(`[email not configured] To: ${to}\nSubject: ${subject}\n${text}`);
    return;
  }
  try {
    // Set up transporter
    const transporter = nodemailer.createTransport({
      service: 'Gmail', // or use SMTP config
      auth: {
        user: process.env.EMAIL_USER, // your Gmail or SMTP email
        pass: process.env.EMAIL_PASS, // your email password or app password
      },
    });

    // Email options
    const mailOptions = {
      from: process.env.EMAIL_USER,
      to,
      subject,
      text,
    };

    // Send the email
    await transporter.sendMail(mailOptions);
    console.log(`Email sent to ${to}`);
    
  } catch (error) {
    console.error("Error sending email", error);
    const failure = new Error("Email could not be sent");
    failure.code = 'EMAIL_FAILED'; // lets callers tell this apart from other errors
    throw failure;
  }
};

module.exports = sendEmail;
