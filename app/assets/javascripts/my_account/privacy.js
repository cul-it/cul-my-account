// FOR DEV ENVIRONMENTS ONLY - provide privacy filter option when using DEBUG_USER
window.toggleBlurredElements = () => {
    const privacyToggle = document.getElementById('privacy-toggle')
    if (privacyToggle) {
        document.querySelectorAll('[data-blur-target]').forEach((element) => {
            element.classList.toggle('blurred', privacyToggle.checked);
        });
    }   
};
