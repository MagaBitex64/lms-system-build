from typing import Annotated
from pydantic import BaseModel, ConfigDict, Field

AUDIENCES = {"grade10": "10-сынып", "grade11": "11-сынып", "graduate": "Мектеп түлегі", "parent": "Ата-ана"}
FORMATS = {"online": "Онлайн", "offline": "Офлайн", "undecided": "Әлі шешкен жоқпын"}
UTM_FIELDS = ("utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term")


class AudienceLabels(BaseModel):
    model_config = ConfigDict(extra="forbid")
    grade10: str = Field(min_length=1, max_length=80)
    grade11: str = Field(min_length=1, max_length=80)
    graduate: str = Field(min_length=1, max_length=80)
    parent: str = Field(min_length=1, max_length=80)


class FormatLabels(BaseModel):
    model_config = ConfigDict(extra="forbid")
    online: str = Field(min_length=1, max_length=80)
    offline: str = Field(min_length=1, max_length=80)
    undecided: str = Field(min_length=1, max_length=80)


TitleLine = Annotated[str, Field(min_length=1, max_length=36)]


class ConsultationConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    enabled: bool = True
    quick_enabled: bool = True
    title: tuple[TitleLine, TitleLine, TitleLine] = ("ҰБТ-ға", "дайындықты", "бірге бастайық")
    description: str = Field(default="Саған ыңғайлы оқу форматын бірге таңдайық.", min_length=1, max_length=240)
    parent_description: str = Field(default="Балаңызға ыңғайлы оқу форматын бірге таңдайық.", min_length=1, max_length=240)
    audience_question: str = Field(default="Өзің туралы айтып бер", min_length=1, max_length=120)
    format_question: str = Field(default="Қалай оқығың келеді?", min_length=1, max_length=120)
    parent_question: str = Field(default="Балаңызға қай формат ыңғайлы?", min_length=1, max_length=120)
    contact_question: str = Field(default="Соңғы бір қадам қалды!", min_length=1, max_length=120)
    quick_question: str = Field(default="Нөміріңді қалдыр", min_length=1, max_length=120)
    audiences: AudienceLabels = AudienceLabels(**AUDIENCES)
    formats: FormatLabels = FormatLabels(**FORMATS)
    parent_undecided: str = Field(default="Әлі шешкен жоқпыз", min_length=1, max_length=80)
    submit_label: str = Field(default="Тегін кеңес алу", min_length=1, max_length=60)
    success_title: str = Field(default="Өтінім қабылданды!", min_length=1, max_length=120)
    success_message: str = Field(default="Кеңесшіміз жақын арада сізбен хабарласады.", min_length=1, max_length=240)
    whatsapp: str = Field(default="77474794383", pattern=r"^(?:[1-9][0-9]{6,14})?$")
    whatsapp_message: str = Field(default="Сәлеметсіз бе! ҰБТ-ға дайындық бойынша тегін кеңес алғым келеді.", max_length=500)

    @staticmethod
    def label_format(settings, audience, mode):
        return settings["parent_undecided"] if audience == "parent" and mode == "undecided" else settings["formats"][mode]
