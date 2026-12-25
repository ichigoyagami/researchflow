from __future__ import annotations

import sys
import shutil
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

try:
    from pyopenvba import WordFile
except ImportError as exc:
    raise SystemExit(
        "pyOpenVBA is required only to regenerate ResearchFlow.dotm. "
        "Install it with: python -m pip install pyopenvba==3.0.1"
    ) from exc


HERE = Path(__file__).resolve().parent
SOURCE = HERE / "ResearchFlow.bas"
RIBBON = HERE / "ribbon.xml"
OUTPUT = HERE / "ResearchFlow.dotm"
CONTENT_TYPES = "[Content_Types].xml"
ROOT_RELS = "_rels/.rels"
CUSTOM_UI = "customUI/customUI14.xml"
CUSTOM_UI_RELS = "customUI/_rels/customUI14.xml.rels"
ICONS = {
    "rfCitation": "citation.png",
    "rfConvert": "convert.png",
    "rfUsage": "usage.png",
    "rfBibliography": "bibliography.png",
    "rfAnnotation": "annotation.png",
    "rfNote": "note.png",
    "rfPreferences": "preferences.png",
    "rfRefresh": "refresh.png",
    "rfUnlink": "unlink.png",
    "rfOpen": "open.png",
}
ICONS_DIR = HERE / "icons"
DOCUMENT_TYPE = "application/vnd.ms-word.document.macroEnabled.main+xml"
TEMPLATE_TYPE = "application/vnd.ms-word.template.macroEnabledTemplate.main+xml"
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
CONTENT_NS = "http://schemas.openxmlformats.org/package/2006/content-types"
UI_REL_TYPE = "http://schemas.microsoft.com/office/2007/relationships/ui/extensibility"
IMAGE_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"


def module_source() -> str:
    source = SOURCE.read_text(encoding="ascii").replace("\r\n", "\n").replace("\r", "\n")
    return 'Attribute VB_Name = "Module1"\r\n' + source.replace("\n", "\r\n")


def zip_info(name: str, original: zipfile.ZipInfo | None = None) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    if original is not None:
        info.external_attr = original.external_attr
    return info


def add_ribbon_relationship(data: bytes) -> bytes:
    ET.register_namespace("", REL_NS)
    root = ET.fromstring(data)
    for relationship in root:
        if relationship.get("Type") == UI_REL_TYPE:
            root.remove(relationship)
    ET.SubElement(
        root,
        f"{{{REL_NS}}}Relationship",
        {
            "Id": "rIdResearchFlowRibbon",
            "Type": UI_REL_TYPE,
            "Target": CUSTOM_UI,
        },
    )
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def add_png_content_type(data: bytes) -> bytes:
    ET.register_namespace("", CONTENT_NS)
    root = ET.fromstring(data)
    has_png = any(
        item.tag == f"{{{CONTENT_NS}}}Default"
        and item.get("Extension", "").lower() == "png"
        for item in root
    )
    if not has_png:
        root.insert(
            0,
            ET.Element(
                f"{{{CONTENT_NS}}}Default",
                {"Extension": "png", "ContentType": "image/png"},
            ),
        )
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def image_relationships() -> bytes:
    ET.register_namespace("", REL_NS)
    root = ET.Element(f"{{{REL_NS}}}Relationships")
    for image_id, filename in ICONS.items():
        ET.SubElement(
            root,
            f"{{{REL_NS}}}Relationship",
            {
                "Id": image_id,
                "Type": IMAGE_REL_TYPE,
                "Target": f"images/{filename}",
            },
        )
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def build() -> None:
    with tempfile.TemporaryDirectory(prefix="researchflow-word-") as temporary:
        docm = Path(temporary) / "ResearchFlow.docm"
        staged = Path(temporary) / "ResearchFlow.dotm"

        with WordFile.create_new(docm) as document:
            document.set_module("Module1", module_source())
            document.vba_project().rename_module("Module1", "ResearchFlow")
            document.save()

        with zipfile.ZipFile(docm, "r") as source_zip, zipfile.ZipFile(
            staged, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9
        ) as output_zip:
            for original in source_zip.infolist():
                data = source_zip.read(original.filename)
                if original.filename == CONTENT_TYPES:
                    text = data.decode("utf-8")
                    if DOCUMENT_TYPE not in text:
                        raise RuntimeError("Unexpected Word document content type")
                    data = add_png_content_type(
                        text.replace(DOCUMENT_TYPE, TEMPLATE_TYPE).encode("utf-8")
                    )
                elif original.filename == ROOT_RELS:
                    data = add_ribbon_relationship(data)
                output_zip.writestr(zip_info(original.filename, original), data)
            output_zip.writestr(zip_info(CUSTOM_UI), RIBBON.read_bytes())
            output_zip.writestr(zip_info(CUSTOM_UI_RELS), image_relationships())
            for filename in ICONS.values():
                icon = ICONS_DIR / filename
                if not icon.is_file():
                    raise RuntimeError(f"Ribbon icon is missing: {icon}")
                output_zip.writestr(
                    zip_info(f"customUI/images/{filename}"), icon.read_bytes()
                )

        shutil.copyfile(staged, OUTPUT)


def validate() -> None:
    required = {
        CONTENT_TYPES,
        ROOT_RELS,
        "word/vbaProject.bin",
        CUSTOM_UI,
        CUSTOM_UI_RELS,
        *(f"customUI/images/{filename}" for filename in ICONS.values()),
    }
    with zipfile.ZipFile(OUTPUT, "r") as archive:
        names = set(archive.namelist())
        missing = sorted(required - names)
        if missing:
            raise RuntimeError(f"Template is missing required parts: {missing}")
        if TEMPLATE_TYPE.encode() not in archive.read(CONTENT_TYPES):
            raise RuntimeError("Template content type was not applied")
        ribbon = archive.read(CUSTOM_UI).decode("utf-8")
        for callback in (
            "RFAddEditCitation",
            "RFConvertCitations",
            "RFReviewCitationUsage",
            "RFAddEditBibliography",
            "RFAddAnnotation",
            "RFAddNote",
            "RFDocumentPreferences",
            "RFRefresh",
            "RFUnlinkCitations",
            "RFOpenApp",
        ):
            if callback not in ribbon:
                raise RuntimeError(f"Ribbon callback is missing: {callback}")
        relationships = archive.read(CUSTOM_UI_RELS).decode("utf-8")
        for image_id in ICONS:
            if f'Id="{image_id}"' not in relationships:
                raise RuntimeError(f"Ribbon image relationship is missing: {image_id}")

    with WordFile(OUTPUT) as document:
        names = document.module_names()
        if "ResearchFlow" not in names:
            raise RuntimeError(f"ResearchFlow VBA module is missing: {names}")
        source = document.get_module("ResearchFlow")
        for procedure in (
            "RFAddEditCitation",
            "RFConvertCitations",
            "RFReviewCitationUsage",
            "RFAddEditBibliography",
            "RFAddAnnotation",
            "RFAddNote",
            "RFDocumentPreferences",
            "RFRefresh",
            "RFUnlinkCitations",
            "RFOpenApp",
        ):
            if procedure not in source:
                raise RuntimeError(f"VBA procedure is missing: {procedure}")
        if "Zotero" in source:
            raise RuntimeError("Zotero-specific VBA was retained")


if __name__ == "__main__":
    build()
    validate()
    print(f"Built and verified {OUTPUT}")
