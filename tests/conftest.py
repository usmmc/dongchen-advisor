"""Keep test output clear of unrelated optional-proxy dependency warnings."""
import warnings


def pytest_configure(config):
    del config
    warnings.filterwarnings(
        'ignore',
        message=r'SOCKS support in urllib3 requires the installation of optional dependencies: specifically, PySocks\.',
        category=Warning,
        module=r'urllib3\.contrib\.socks',
    )
